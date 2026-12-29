import { z } from 'zod';
import { agentById } from '../shared/agents.js';
import { assertDailyLimit, type ChatMessage } from '../server/ai.js';
import { aiFor, runFree } from '../server/claude.js';
import { groqConnected } from '../server/groq.js';
import { HttpError } from '../server/env.js';
import { handle, must, requireOwner } from '../server/http.js';
import { systemPrompt } from '../server/prompts.js';
import { jarvisTools } from '../server/tools.js';
import { SPOKEN, spokenTools } from '../server/spoken.js';
import { enqueue, kickWorker } from '../server/worker.js';

const Body = z.object({ conversation_id: z.string().uuid().nullable(), message: z.string().trim().min(1).max(8000), spoken: z.boolean().default(false) });
const MESSAGES_PER_HOUR = 60;

/** Chat with Jarvis. The reply streams back as server-sent events. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Write a message of up to 8,000 characters.');
  const { message, spoken } = parsed.data;

  const { count, error } = await db.from('messages').select('id', { count: 'exact', head: true })
    .eq('role', 'user').gte('created_at', new Date(Date.now() - 3_600_000).toISOString());
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= MESSAGES_PER_HOUR) throw new HttpError(429, 'That is a lot of messages in one hour. Please wait a little.');
  const run = await aiFor(db, 'jarvis');
  if (run === runFree && !(await groqConnected(db))) await assertDailyLimit(db);

  let id = parsed.data.conversation_id;
  if (id) {
    const own = await db.from('conversations').select('id').eq('id', id).maybeSingle();
    if (!own.data) throw new HttpError(404, 'That chat was not found.');
  } else {
    id = must(await db.from('conversations').insert({ title: message.slice(0, 60) }).select('id').single()).id as string;
  }
  const past = must(await db.from('messages').select('role, content').eq('conversation_id', id).order('created_at', { ascending: false }).limit(30)).reverse();
  while (past.length && past[0].role !== 'user') past.shift();
  must(await db.from('messages').insert({ conversation_id: id, role: 'user', content: message }).select('id'));

  const jarvis = agentById('jarvis')!;
  const system = `${await systemPrompt(db, jarvis, 'chat')}${spoken ? `\n\n${SPOKEN}` : ''}`;
  const asked = past.at(-1)?.role === 'assistant'; // a yes only counts as an answer to Jarvis
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => { try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { /* the reader left */ } };
      let reply = '';
      send({ type: 'start', conversation_id: id });
      try {
        await run({
          db, agentId: 'jarvis', system, signal: abort.signal, effort: 'low', maxTurns: 14, timeoutMs: 50_000, // Netlify stops a reply after 60 seconds
          tools: spokenTools(spoken, asked, message, jarvisTools({ db, agentId: 'jarvis', client: null }, async (agent_id, client_id, instruction) => {
            const job = await enqueue(db, { agent_id, client_id, instruction, trigger: 'jarvis' });
            await kickWorker();
            return job;
          })),
          messages: [...past as ChatMessage[], { role: 'user', content: `${message}\n\n(Today is ${new Date().toISOString().slice(0, 10)}.)` }],
          onText: (text) => { reply += text; send({ type: 'text', text }); },
          onTool: (name) => send({ type: 'tool', name }),
        });
        send({ type: 'done' });
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(e);
        send({ type: 'error', error: e instanceof HttpError ? e.message : 'Jarvis hit a problem. Please try again.' });
      }
      if (reply.trim()) {
        const saved = await db.from('messages').insert({ conversation_id: id, role: 'assistant', content: reply.trim() });
        if (saved.error) console.error(saved.error.message);
      }
      try { controller.close(); } catch { /* already closed */ }
    },
    cancel() { abort.abort(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
});
