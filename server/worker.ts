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
export async function enqueue(db: SupabaseClient, job: { agent_id: string; client_id: string | null; instruction?: string; task_id?: string; trigger: 'owner' | 'jarvis' | 'schedule' | 'revision' }): Promise<string> {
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

export const taskText = (t: { title: string; details: string }) => [t.title, t.details !== t.title && t.details].filter(Boolean).join('\n');

/** Gives one task to its agent, which works on it here in the app. */
export async function runTask(db: SupabaseClient, id: string): Promise<string> {
  const t = must(await db.from('tasks').select('id, title, details, agent_id, client_id, status').eq('id', id).limit(1))[0];
  if (!t) throw new HttpError(404, 'That task was not found.');
  if (!t.agent_id) throw new HttpError(400, 'Give this task to an agent first.');
  if (t.status !== 'open' && t.status !== 'in_progress') throw new HttpError(409, 'Move this task back to To do first.');
  const agent = agentById(t.agent_id);
  if (agent?.perClient && !t.client_id) throw new HttpError(400, `Choose a client for this task. ${agent.name} works for one client at a time.`);
  let job: string;
  try { job = await enqueue(db, { agent_id: t.agent_id, client_id: agent?.perClient ? t.client_id : null, instruction: taskText(t), task_id: t.id, trigger: 'owner' }); }
  catch (e) { throw e instanceof Error && e.message.includes('agent_jobs_one_per_task') ? new HttpError(409, 'An agent is already working on this task.') : e; }
  must(await db.from('tasks').update({ status: 'in_progress' }).eq('id', t.id).eq('status', 'open').select('id'));
  return job;
}

/** Runs every task in To do that belongs to an agent. Says which ones could not start, and why. */
export async function startTasks(db: SupabaseClient): Promise<{ started: number; skipped: { title: string; reason: string }[] }> {
  const tasks = must(await db.from('tasks').select('id, title, agent_id').eq('status', 'open').order('created_at').limit(200)).filter((t) => t.agent_id);
  const skipped: { title: string; reason: string }[] = [];
  for (const t of tasks) {
    try { await runTask(db, t.id); }
    catch (e) { if (!(e instanceof HttpError)) throw e; skipped.push({ title: t.title, reason: e.message }); }
  }
  return { started: tasks.length - skipped.length, skipped };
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
