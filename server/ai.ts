import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { env, HttpError } from './env.js';
import { must } from './http.js';

export const MODEL = process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-6';

// USD per million tokens, used for the monthly budget. The Claude Console has the exact bill.
const PRICES: Record<string, { in: number; out: number; cacheRead: number }> = {
  'claude-opus-5-6': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-sonnet-5-6': { in: 2, out: 10, cacheRead: 0.1 },
};
const WEB_SEARCH_USD = 0.01;

type Usage = Anthropic.Beta.Messages.BetaUsage;
export function costOf(model: string, u: Usage) {
  const p = PRICES[model] ?? PRICES['claude-opus-5-6'];
  return (u.input_tokens * p.in + (u.cache_creation_input_tokens ?? 0) * p.in * 1.25 + (u.cache_read_input_tokens ?? 0) * p.cacheRead + u.output_tokens * p.out) / 1e6
    + (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
}

export async function assertBudget(db: SupabaseClient) {
  const [spent, settings] = await Promise.all([db.rpc('ai_spend_this_month'), db.from('settings').select('monthly_ai_budget_usd').single()]);
  if (spent.error) throw new Error(spent.error.message);
  if (Number(spent.data) >= Number(must(settings).monthly_ai_budget_usd)) {
    throw new HttpError(402, 'The AI team has reached its monthly budget. Raise it in Settings to continue.');
  }
}

export interface RunOptions {
  db: SupabaseClient;
  agentId: string;
  clientId?: string | null;
  system: string;
  messages: Anthropic.Beta.Messages.BetaMessageParam[];
  tools: Anthropic.Beta.Messages.BetaToolRunnerParams['tools'];
  effort: 'low' | 'medium' | 'high';
  maxTurns: number;
  timeoutMs: number;
  signal?: AbortSignal;
  onText?: (text: string) => void;
  onTool?: (name: string) => void;
}

/** Runs one agent until it finishes, recording what every turn cost. Returns its final text. */
export async function runAgent(o: RunOptions): Promise<string> {
  await assertBudget(o.db);
  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') });
  const limit = AbortSignal.timeout(o.timeoutMs);
  const runner = client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 32_000,
    max_iterations: o.maxTurns,
    stream: true,
    thread: false, // fallbacks need the full conversation on every request
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    output_config: { effort: o.effort },
    system: o.system,
    tools: o.tools,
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
        agent_id: o.agentId, client_id: o.clientId ?? null, model: m.model,
        input_tokens: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0),
        output_tokens: m.usage.output_tokens, cost_usd: costOf(m.model, m.usage).toFixed(6),
      }).select('id'));
      for (const b of m.content) if (b.type === 'tool_use' || b.type === 'server_tool_use') o.onTool?.(b.name);
      if (stop === 'tool_use') { if (text) o.onText?.('\n\n'); await assertBudget(o.db); }
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (limit.aborted) throw new HttpError(504, 'This took too long and was stopped. Try a smaller request.');
    if (e instanceof Anthropic.AuthenticationError) throw new HttpError(503, 'The Claude API key was not accepted. Check ANTHROPIC_API_KEY in Vercel.');
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Claude is busy right now. Try again in a minute.');
    if (e instanceof Anthropic.APIError && e.status) { console.error(e); throw new HttpError(502, `Claude returned an error (status ${e.status}). Check your Claude account and credit.`); }
    throw e;
  }
  if (stop === 'refusal') throw new HttpError(422, 'Claude declined this request. Try asking in a different way.');
  if (stop !== 'end_turn') throw new HttpError(500, 'The agent stopped before finishing. Try a smaller request.');
  return text;
}
