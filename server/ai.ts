import type { SupabaseClient } from '@supabase/supabase-js';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { decrypt, derive, encrypt } from './crypto.js';
import { hasEnv, HttpError } from './env.js';
import { must } from './http.js';

// Google's free plan allows far more requests a day on Flash-Lite than on the larger Flash models.
export const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const USED_UP = "Today's free AI requests are used up. They start again at midnight Pacific time, which is 12:30 or 1:30 PM in India.";

// The key that the owner pasted in Integrations is locked with a key made from the Supabase one, so it needs no other setting.
// If the Supabase key is ever replaced, the owner pastes the Gemini key again.
const lock = () => derive('saved-ai-key');
type KeyId = 'gemini' | 'groq' | 'claude';
const KEY_NAME = { gemini: 'Gemini', groq: 'Groq', claude: 'Claude' };
const keyRow = async (db: SupabaseClient, id: KeyId) => must(await db.from('ai_keys').select('ciphertext, created_at').eq('id', id).limit(1))[0] as { ciphertext: string; created_at: string } | undefined;
/** A key that the owner pasted, or null. */
export async function savedKey(db: SupabaseClient, id: KeyId): Promise<string | null> {
  const saved = await keyRow(db, id);
  if (!saved) return null;
  try { return decrypt(saved.ciphertext, id, lock()); }
  catch { throw new HttpError(503, `The saved ${KEY_NAME[id]} key can no longer be read. Paste it again in Integrations.`); }
}
export async function storeKey(db: SupabaseClient, id: KeyId, key: string) {
  await removeKey(db, id);
  must(await db.from('ai_keys').insert({ id, ciphertext: encrypt(key, id, lock()) }).select('id'));
}
export const removeKey = async (db: SupabaseClient, id: KeyId) => { must(await db.from('ai_keys').delete().eq('id', id).select('id')); };

/** Gemini is at a limit or busy, so the backup may take over. */
export class LimitReached extends HttpError { constructor(message: string) { super(429, message); } }

/** The Gemini key from the hosting settings, or the one that the owner pasted. */
async function geminiKey(db: SupabaseClient): Promise<string | null> {
  if (hasEnv('GEMINI_API_KEY')) return process.env.GEMINI_API_KEY!.trim();
  return savedKey(db, 'gemini');
}
/** When Gemini was connected, or null when it has no key. */
export async function geminiSince(db: SupabaseClient): Promise<string | null> {
  if (hasEnv('GEMINI_API_KEY')) return new Date(0).toISOString();
  return (await keyRow(db, 'gemini'))?.created_at ?? null;
}
/** Tries the key with one small request, then saves it. */
export async function saveGeminiKey(db: SupabaseClient, key: string) {
  const res = await fetch(`${API}/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }] }),
  });
  // A busy service or a used-up day says nothing against the key.
  if (!res.ok && res.status !== 429 && res.status !== 503) {
    console.error('gemini key', res.status, (await res.text()).slice(0, 300));
    throw new HttpError(400, 'Google did not accept this key. Copy the whole key from Google AI Studio, and paste it again.');
  }
  await storeKey(db, 'gemini', key);
}

/** False while the agents have no AI inside this app. The rest of the app works without one. */
export const aiReady = async (db: SupabaseClient) => hasEnv('ANTHROPIC_API_KEY') || Boolean(await geminiSince(db));

/** Something an agent can do. The input is checked against the schema before it runs. */
export interface Tool { name: string; description: string; inputSchema: z.ZodType; run: (input: any) => Promise<string> }
export const tool = <S extends z.ZodType>(t: { name: string; description: string; inputSchema: S; run: (input: z.output<S>) => Promise<string> }): Tool => t;

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export type Runner = (o: RunOptions) => Promise<string>;
interface Part { text?: string; thought?: boolean; functionCall?: { id?: string; name: string; args?: Record<string, unknown> }; [other: string]: unknown }
interface Chunk { candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string }; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } }

// Google accepts only part of JSON Schema. The rest is still checked here when the tool runs.
const KEEP = new Set(['type', 'description', 'enum', 'items', 'properties', 'required', 'anyOf', 'minimum', 'maximum', 'minItems', 'maxItems']);
function simplify(s: any): any {
  if (Array.isArray(s)) return s.map(simplify);
  if (!s || typeof s !== 'object') return s;
  return Object.fromEntries(Object.entries(s).filter(([k]) => KEEP.has(k)).map(([k, v]) => [k,
    k === 'properties' ? Object.fromEntries(Object.entries(v as object).map(([p, d]) => [p, simplify(d)])) : simplify(v)]));
}
export const declare = (t: Tool) => {
  const schema: { properties?: object } = simplify(z.toJSONSchema(t.inputSchema, { io: 'input' }));
  return { name: t.name, description: t.description, ...(Object.keys(schema.properties ?? {}).length ? { parametersJsonSchema: schema } : {}) };
};

/** Keeps the team inside the free daily allowance, so work stops with a clear message. */
export async function assertDailyLimit(db: SupabaseClient) {
  const [used, settings] = await Promise.all([db.rpc('ai_requests_today'), db.from('settings').select('daily_ai_requests').single()]);
  if (used.error) throw new Error(used.error.message);
  if (Number(used.data) >= Number(must(settings).daily_ai_requests)) throw new LimitReached(`${USED_UP} The limit is in Settings.`);
}

async function* readEvents(res: Response): AsyncGenerator<Chunk> {
  let buffer = '';
  for await (const text of res.body!.pipeThrough(new TextDecoderStream())) {
    buffer += text;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const l of lines) if (l.startsWith('data:')) yield JSON.parse(l.slice(5));
  }
  if (buffer.startsWith('data:')) yield JSON.parse(buffer.slice(5));
}

/** Sends one request. Waits and tries again when Google asks for a short pause. */
async function send(key: string, body: object, signal: AbortSignal, deadline: number): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/${MODEL}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal,
    });
    if (res.ok) return res;
    const text = await res.text();
    if (res.status === 429 && /PerDay/i.test(text)) throw new LimitReached(USED_UP);
    const busy = res.status === 429 || res.status === 503;
    const wait = Math.ceil(Number(text.match(/"retryDelay":\s*"([\d.]+)s"/)?.[1] ?? attempt * 5)) * 1000 + 500;
    if (busy && attempt < 6 && Date.now() + wait < deadline) { await sleep(wait, undefined, { signal }); continue; }
    if (busy) throw new LimitReached('The free AI service is busy right now. Try again in a minute.');
    console.error('gemini', res.status, text.slice(0, 1000));
    if (res.status === 401 || res.status === 403 || /API_KEY_INVALID/.test(text)) throw new HttpError(503, 'Google did not accept the Gemini key. Paste a new one in Integrations, or check GEMINI_API_KEY if you set it in your hosting settings.');
    throw new HttpError(502, `The AI service returned an error (status ${res.status}). Please try again.`);
  }
}

export interface RunOptions {
  db: SupabaseClient;
  agentId: string;
  clientId?: string | null;
  system: string;
  messages: ChatMessage[];
  tools: Tool[];
  maxTurns: number;
  /** How hard Claude thinks. Gemini ignores it. */
  effort?: 'low' | 'medium';
  timeoutMs: number;
  signal?: AbortSignal;
  onText?: (text: string) => void;
  onTool?: (name: string, input: unknown) => void;
  /** Called when the backup takes over. */
  onBackup?: () => void;
}

/** Runs one agent until it finishes, counting every request. Returns its final text. */
export async function runAgent(o: RunOptions): Promise<string> {
  const deadline = Date.now() + o.timeoutMs;
  const limit = AbortSignal.timeout(o.timeoutMs);
  const signal = o.signal ? AbortSignal.any([limit, o.signal]) : limit;
  const key = await geminiKey(o.db);
  if (!key) throw new HttpError(503, 'Gemini is not connected. Paste your free key in Integrations.');
  const contents: { role: 'user' | 'model'; parts: Part[] }[] = o.messages.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] }));
  const tools = o.tools.length ? [{ functionDeclarations: o.tools.map(declare) }] : undefined;
  try {
    for (let turn = 0; turn < o.maxTurns; turn++) {
      await assertDailyLimit(o.db);
      const res = await send(key, { systemInstruction: { parts: [{ text: o.system }] }, contents, tools }, signal, deadline);
      const parts: Part[] = [];
      let text = '', finish = '', usage: Chunk['usageMetadata'];
      for await (const c of readEvents(res)) {
        if (c.promptFeedback?.blockReason) finish = c.promptFeedback.blockReason;
        usage = c.usageMetadata ?? usage;
        const candidate = c.candidates?.[0];
        finish = candidate?.finishReason ?? finish;
        for (const p of candidate?.content?.parts ?? []) {
          parts.push(p); // sent back unchanged: Google needs its own markers on the next turn
          if (p.text && !p.thought) { text += p.text; o.onText?.(p.text); }
        }
      }
      must(await o.db.from('ai_usage').insert({
        agent_id: o.agentId, client_id: o.clientId ?? null, model: MODEL, input_tokens: usage?.promptTokenCount ?? 0,
        output_tokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
      }).select('id'));

      if (finish && finish !== 'STOP') {
        console.error('gemini finish', finish);
        throw finish === 'MAX_TOKENS' ? new HttpError(500, 'The agent stopped before finishing. Try a smaller request.')
          : finish === 'MALFORMED_FUNCTION_CALL' ? new HttpError(502, 'The AI made a mistake while working. Please try again.')
          : new HttpError(422, 'The AI service declined this request. Try asking in a different way.');
      }
      const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
      if (!calls.length) {
        if (!text.trim()) throw new HttpError(502, 'The AI service sent an empty answer. Please try again.');
        return text;
      }
      if (text) o.onText?.('\n\n');
      const results: Part[] = [];
      for (const call of calls) {
        signal.throwIfAborted();
        o.onTool?.(call.name, call.args);
        results.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: await runTool(o.tools, call.name, call.args ?? {}) } });
      }
      contents.push({ role: 'model', parts }, { role: 'user', parts: results });
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (limit.aborted) throw new HttpError(504, 'This took too long and was stopped. Try a smaller request.');
    throw e;
  }
  throw new HttpError(500, 'The agent stopped before finishing. Try a smaller request.');
}

/** A failed tool is reported to the agent, so it can correct itself. */
export async function runTool(tools: Tool[], name: string, args: unknown): Promise<object> {
  const t = tools.find((x) => x.name === name);
  if (!t) return { error: `There is no tool called ${name}.` };
  const input = t.inputSchema.safeParse(args);
  if (!input.success) return { error: `The input is not valid. ${z.prettifyError(input.error)}` };
  try { return { result: await t.run(input.data) }; }
  catch (e) { return { error: e instanceof Error ? e.message : 'The tool failed.' }; }
}
