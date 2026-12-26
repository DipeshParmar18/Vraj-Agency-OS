import type { SupabaseClient } from '@supabase/supabase-js';
import { agentById } from '../shared/agents.js';
import { aiFor } from './claude.js';
import { internalAuth } from './crypto.js';
import { appUrl, HttpError } from './env.js';
import { must } from './http.js';
import { systemPrompt } from './prompts.js';
import { clientTools, jarvisTools, salesTools } from './tools.js';

interface Job { id: string; agent_id: string; client_id: string | null; instruction: string }

/** Adds work to the queue. The caller then calls kickWorker(). */
export async function enqueue(db: SupabaseClient, job: { agent_id: string; client_id: string | null; instruction?: string; trigger: 'owner' | 'jarvis' | 'schedule' | 'revision' }): Promise<string> {
  const agent = agentById(job.agent_id);
  if (!agent) throw new HttpError(400, 'Unknown agent.');
  if (agent.perClient && !job.client_id) throw new HttpError(400, 'Choose a client for this agent.');
  const setting = must(await db.from('agent_settings').select('enabled, name').eq('agent_id', agent.id).single());
  if (!setting.enabled) throw new HttpError(409, `${setting.name || agent.name} is switched off. Turn it on in AI team.`);
  await aiFor(db, agent.id); // stops here when the agent has no AI to use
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
  return (await aiFor(db, agent.id))({
    db, agentId: agent.id, clientId: job.client_id, tools, timeoutMs, maxTurns: 20,
    system: await systemPrompt(db, agent, 'job'),
    messages: [{ role: 'user', content: `Today is ${new Date().toISOString().slice(0, 10)}.\n\nYour task: ${job.instruction || agent.defaultTask}` }],
  });
}

/** Works through the queue for as long as this server call can last, then hands over. */
export async function work(db: SupabaseClient, acceptJobsForMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < acceptJobsForMs) {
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
  await kickWorker();
}

async function callWorker() {
  const res = await fetch(`${appUrl()}/api/worker`, { method: 'POST', headers: { Authorization: internalAuth() }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) console.error('The worker did not start. Status', res.status);
}
/** Starts the worker. It answers at once and works in the background. */
export const kickWorker = () => callWorker().catch((e) => console.error('worker', e));
