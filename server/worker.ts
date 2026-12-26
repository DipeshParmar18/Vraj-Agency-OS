import { waitUntil } from '@vercel/functions';
import type { SupabaseClient } from '@supabase/supabase-js';
import { agentById } from '../shared/agents.js';
import { runAgent } from './ai.js';
import { env, HttpError } from './env.js';
import { must } from './http.js';
import { systemPrompt } from './prompts.js';
import { clientTools, jarvisTools, salesTools } from './tools.js';

interface Job { id: string; agent_id: string; client_id: string | null; instruction: string }

/** Adds work to the queue. The caller then calls kickWorker(). */
export async function enqueue(db: SupabaseClient, job: { agent_id: string; client_id: string | null; instruction?: string; trigger: 'owner' | 'jarvis' | 'schedule' | 'revision' }): Promise<string> {
  const agent = agentById(job.agent_id);
  if (!agent) throw new HttpError(400, 'Unknown agent.');
  if (agent.perClient && !job.client_id) throw new HttpError(400, 'Choose a client for this agent.');
  const setting = must(await db.from('agent_settings').select('enabled').eq('agent_id', agent.id).single());
  if (!setting.enabled) throw new HttpError(409, `${agent.name} is switched off. Turn it on in AI team.`);
  const { count, error } = await db.from('agent_jobs').select('id', { count: 'exact', head: true }).in('status', ['queued', 'running']);
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= 100) throw new HttpError(429, 'The AI team already has 100 jobs waiting. Let it catch up first.');
  return must(await db.from('agent_jobs').insert(job).select('id').single()).id;
}

async function runJob(db: SupabaseClient, job: Job, timeoutMs: number) {
  const agent = agentById(job.agent_id);
  if (!agent) throw new HttpError(400, 'Unknown agent.');
  const base = { db, agentId: agent.id, jobId: job.id, client: null };
  let tools;
  if (agent.id === 'jarvis') tools = jarvisTools(base, null); // a briefing only reads, so it cannot start more work
  else if (agent.id === 'sales') tools = salesTools(base);
  else {
    const client = must(await db.from('clients').select('id, website').eq('id', job.client_id!).single());
    tools = clientTools({ ...base, client });
  }
  return runAgent({
    db, agentId: agent.id, clientId: job.client_id, tools, timeoutMs, maxTurns: 20, effort: 'medium',
    system: await systemPrompt(db, agent, 'job'),
    messages: [{ role: 'user', content: `Today is ${new Date().toISOString().slice(0, 10)}.\n\nYour task: ${job.instruction || agent.defaultTask}` }],
  });
}

/** Works through the queue for as long as this server call can last, then hands over. */
export async function work(db: SupabaseClient) {
  const started = Date.now();
  while (Date.now() - started < 60_000) {
    const [job] = must(await db.rpc('claim_job')) as Job[];
    if (!job) return;
    try {
      const result = await runJob(db, job, 220_000);
      must(await db.from('agent_jobs').update({ status: 'done', result, error: '', finished_at: new Date().toISOString() }).eq('id', job.id).select('id'));
    } catch (e) {
      if (!(e instanceof HttpError)) console.error('job', job.id, e);
      const error = e instanceof HttpError ? e.message : 'The run failed unexpectedly. Try again.';
      await db.from('agent_jobs').update({ status: 'failed', error, finished_at: new Date().toISOString() }).eq('id', job.id);
    }
  }
  await callWorker();
}

async function callWorker() {
  const res = await fetch(`${env('APP_URL').replace(/\/$/, '')}/api/worker`, { method: 'POST', headers: { Authorization: `Bearer ${env('CRON_SECRET')}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) console.error('The worker did not start. Check APP_URL and CRON_SECRET. Status', res.status);
}
export const kickWorker = () => waitUntil(callWorker().catch((e) => console.error('worker', e)));
