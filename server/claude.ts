import Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { aiReady, geminiSince, LimitReached, runAgent, type Runner } from './ai.js';
import { env, hasEnv, HttpError } from './env.js';
import { groqConnected, runGroq } from './groq.js';
import { must } from './http.js';

// Claude is billed by use. An agent uses it only when the owner has picked Claude for it,
// allowed some requests a day in Settings, and added a key.
const MODEL = 'claude-opus-5-6';

async function requestsLeft(db: SupabaseClient): Promise<number> {
  const allowed = Number(must(await db.from('settings').select('daily_claude_requests').single()).daily_claude_requests);
  if (!allowed) return 0;
  const used = await db.rpc('ai_requests_today', { claude: true });
  if (used.error) throw new Error(used.error.message);
  return allowed - Number(used.data);
}

/** The AI an agent uses now: Claude when the owner allows it, otherwise the free one. Either can be missing. */
export async function aiFor(db: SupabaseClient, agentId: string): Promise<Runner> {
  if (!(await aiReady(db))) throw new HttpError(503, 'The AI team is switched off, because no AI is connected yet.');
  if (hasEnv('ANTHROPIC_API_KEY')) {
    const { ai } = must(await db.from('agent_settings').select('ai').eq('agent_id', agentId).single());
    if (ai === 'claude' && (await requestsLeft(db)) > 0) return runClaude;
  }
  if (!(await geminiSince(db))) throw new HttpError(503, 'This agent has no AI to use. Choose Claude for it in AI team, and check the daily Claude number in Settings.');
  return runFree;
}

/** Gemini, and Groq while Gemini is at its limit. */
export const runFree: Runner = async (o) => {
  const started = Date.now(), did: string[] = [];
  try { return await runAgent({ ...o, onTool: (name, input) => { did.push(name); o.onTool?.(name, input); } }); }
  catch (e) {
    if (!(e instanceof LimitReached) || !(await groqConnected(o.db))) throw e;
    o.onBackup?.();
    // Groq starts from the beginning, so it hears what was already done.
    const messages = did.length ? o.messages.map((m, i) => (i < o.messages.length - 1 ? m : { ...m, content: `An earlier try at this stopped part way, after these steps: ${did.join(', ')}. Look at what is already saved first, and do not save or start anything twice.\n\n${m.content}` })) : o.messages;
    return runGroq({ ...o, messages, timeoutMs: o.timeoutMs - (Date.now() - started) });
  }
};

const runClaude: Runner = async (o) => {
  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') });
  const limit = AbortSignal.timeout(o.timeoutMs);
  const runner = client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 16_000,
    max_iterations: o.maxTurns,
    stream: true,
    thread: false, // fallbacks need the full conversation on every request
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    output_config: { effort: o.effort ?? 'medium' },
    system: o.system,
    tools: o.tools.map((t) => betaZodTool(t as Parameters<typeof betaZodTool>[0])),
    messages: o.messages,
  }, { signal: o.signal ? AbortSignal.any([limit, o.signal]) : limit });

  let text = '';
  let stop: string | null = null;
  try {
    for await (const stream of runner) {
      text = '';
      stream.on('text', (d) => { text += d; o.onText?.(d); });
      const m = await stream.finalMessage();
      stop = m.stop_reason;
      must(await o.db.from('ai_usage').insert({
        agent_id: o.agentId, client_id: o.clientId ?? null, model: m.model, output_tokens: m.usage.output_tokens,
        input_tokens: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0),
      }).select('id'));
      for (const b of m.content) if (b.type === 'tool_use') o.onTool?.(b.name, b.input);
      if (stop === 'tool_use') {
        if (text) o.onText?.('\n\n');
        if ((await requestsLeft(o.db)) <= 0) throw new HttpError(429, 'The team reached its Claude limit for today.');
      }
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (limit.aborted) throw new HttpError(504, 'This took too long and was stopped. Try a smaller request.');
    if (e instanceof Anthropic.AuthenticationError) throw new HttpError(503, 'Claude did not accept the key. Check ANTHROPIC_API_KEY in your hosting settings, or set Claude to 0 in Settings.');
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Claude is busy right now. Try again in a minute.');
    if (e instanceof Anthropic.APIError && e.status) { console.error(e); throw new HttpError(502, `Claude returned an error (status ${e.status}). Check your Claude account and credit, or set Claude to 0 in Settings.`); }
    throw e;
  }
  if (stop === 'refusal') throw new HttpError(422, 'Claude declined this request. Try asking in a different way.');
  if (stop !== 'end_turn') throw new HttpError(500, 'The agent stopped before finishing. Try a smaller request.');
  return text;
};
