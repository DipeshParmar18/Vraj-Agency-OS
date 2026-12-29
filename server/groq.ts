import { setTimeout as sleep } from 'node:timers/promises';
import { declare, runTool, savedKey, storeKey, type Runner } from './ai.js';
import { HttpError } from './env.js';
import { must } from './http.js';

// The free backup. Each model has its own small allowance (about 8,000 tokens a minute and 100 requests a day),
// so requests are kept short, and the second model steps in while the first has to wait.
const API = 'https://api.groq.com/openai/v1';
const MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const SYSTEM = 6000, MESSAGE = 6000, RESULT = 2500, ALL = 10_000, ANSWER_TOKENS = 2000;

interface Call { id: string; type: 'function'; function: { name: string; arguments: string } }
interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: Call[]; tool_call_id?: string; name?: string }

export const groqConnected = async (db: Parameters<typeof savedKey>[0]) => Boolean(await savedKey(db, 'groq'));

/** Tries the key without using any allowance, then saves it. */
export async function saveGroqKey(db: Parameters<typeof savedKey>[0], key: string) {
  const res = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    console.error('groq key', res.status);
    throw new HttpError(400, res.status === 401 || res.status === 403 ? 'Groq did not accept this key. Copy the whole key, and paste it again.' : 'Groq did not answer. Try again in a minute.');
  }
  await storeKey(db, 'groq', key);
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[shortened]` : s);
/** Leaves out the oldest tool results when the conversation gets too long for one request. */
export function fit(messages: Message[]): Message[] {
  const size = () => out.reduce((n, m) => n + (m.content?.length ?? 0) + (m.tool_calls?.reduce((c, t) => c + t.function.arguments.length, 0) ?? 0), 0);
  const out = messages.map((m) => ({ ...m, content: m.content && cut(m.content, m.role === 'tool' ? RESULT : MESSAGE) }));
  const last = out.length - 1;
  for (const [i, m] of out.entries()) if (size() > ALL && m.role === 'tool' && i !== last) m.content = '[left out to save space]';
  return out;
}

const USED_UP = 'Gemini and Groq have both reached their free limit for now. Try again later.';

export const runGroq: Runner = async (o) => {
  const key = await savedKey(o.db, 'groq');
  if (!key) throw new HttpError(503, 'Groq is not connected.');
  const deadline = Date.now() + o.timeoutMs, limit = AbortSignal.timeout(Math.max(1, o.timeoutMs));
  const signal = o.signal ? AbortSignal.any([limit, o.signal]) : limit;
  const messages: Message[] = o.messages.map((m) => ({ role: m.role, content: m.content }));
  const tools = o.tools.map((t) => { const { name, description, parametersJsonSchema } = declare(t); return { type: 'function', function: { name, description, parameters: parametersJsonSchema ?? { type: 'object', properties: {} } } }; });

  const send = async () => {
    for (let mistakes = 0; ;) {
      const waits: number[] = [];
      for (const model of MODELS) {
        const res = await fetch(`${API}/chat/completions`, {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify({ model, messages: [{ role: 'system', content: cut(o.system, SYSTEM) }, ...fit(messages)], max_completion_tokens: ANSWER_TOKENS, reasoning_effort: 'low', ...(tools.length ? { tools } : {}) }),
        });
        if (res.ok) return { model, data: await res.json() as { choices?: { message: Message; finish_reason: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } };
        const text = (await res.text()).slice(0, 600);
        if (res.status === 429 || res.status >= 500) { waits.push(Number(res.headers.get('retry-after')) || 10); continue; }
        console.error('groq', res.status, text);
        if (res.status === 401 || res.status === 403) throw new HttpError(503, 'Groq did not accept its key. Paste a new one in Integrations.');
        if (res.status === 413) throw new HttpError(422, 'This task is too big for Groq, the free backup. Run it again when Gemini is back.');
        // The model wrote a tool call that Groq could not read. It usually gets it right the next time.
        if (res.status === 400 && /tool/i.test(text) && ++mistakes < 3) { waits.push(0); break; }
        throw new HttpError(502, `Groq returned an error (status ${res.status}). Please try again.`);
      }
      const wait = Math.min(...waits) * 1000 + 250;
      if (Date.now() + wait > deadline) throw new HttpError(429, USED_UP);
      await sleep(wait, undefined, { signal });
    }
  };

  try {
    for (let turn = 0; turn < o.maxTurns; turn++) {
      const { model, data } = await send();
      must(await o.db.from('ai_usage').insert({ agent_id: o.agentId, client_id: o.clientId ?? null, model: `groq/${model}`, input_tokens: data.usage?.prompt_tokens ?? 0, output_tokens: data.usage?.completion_tokens ?? 0 }).select('id'));
      const choice = data.choices?.[0], calls = choice?.message.tool_calls ?? [], text = choice?.message.content ?? '';
      if (choice?.finish_reason === 'length') throw new HttpError(500, 'The agent stopped before finishing. Try a smaller request.');
      if (text) o.onText?.(text);
      if (!calls.length) {
        if (!text.trim()) throw new HttpError(502, 'The AI service sent an empty answer. Please try again.');
        return text;
      }
      if (text) o.onText?.('\n\n');
      messages.push({ role: 'assistant', content: text || null, tool_calls: calls });
      for (const c of calls) {
        signal.throwIfAborted();
        let input: unknown;
        try { input = JSON.parse(c.function.arguments || '{}'); } catch { input = null; } // reported to the agent as not valid
        o.onTool?.(c.function.name, input);
        messages.push({ role: 'tool', tool_call_id: c.id, name: c.function.name, content: JSON.stringify(await runTool(o.tools, c.function.name, input)) });
      }
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (limit.aborted) throw new HttpError(504, 'This took too long and was stopped. Groq, the free backup, is slow on bigger tasks. Run it again when Gemini is back.');
    throw e;
  }
  throw new HttpError(500, 'The agent stopped before finishing. Try a smaller request.');
};
