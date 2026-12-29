import { Play } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAi } from '../lib/auth.js';
import { api, refresh, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Job, Task } from '../lib/types.js';
import { KeyForm } from './KeyForm.js';
import { attempt, Modal, Tag } from './bits.js';
import { RunDetails } from './RunDetails.js';

/** The newest runs, read once for a whole list of tasks. */
export const useRuns = () => useTable<Job>('agent_jobs', { order: 'created_at', limit: 100 }).data;

/** Starts the task's agent with one press. Without an AI in the app, it asks for the free key first, and then starts. */
export function RunTask({ task, jobs, wide }: { task: Task; jobs?: Job[]; wide?: boolean }) {
  const { agentName } = useTeam();
  const ai = useAi();
  const [asking, setAsking] = useState(false);
  const last = jobs?.find((j) => j.task_id === task.id);
  const box = wide ? { flexBasis: '100%' } : undefined; // a line of its own in a list
  if (task.agent_id && task.status === 'review' && last) return <div style={box}><RunDetails job={last} /></div>;
  if (!task.agent_id || (task.status !== 'open' && task.status !== 'in_progress')) return null;
  if (last?.status === 'queued' || last?.status === 'running') return <div className="stack" style={{ gap: 6, ...box }}><div className="row"><Tag tone="info">Working</Tag></div><RunDetails job={last} /></div>;
  const name = agentName(task.agent_id);
  const start = () => api('agents', { task_id: task.id });
  const run = () => (ai ? attempt(async () => { await start(); refresh('tasks', 'agent_jobs'); }, `${name} started. The task moves to Review when it is done.`) : setAsking(true));
  return (
    <>
      {last?.status === 'failed' && <span className="down small">{last.error}</span>}
      <button type="button" className="btn" onClick={run} aria-label={`Run "${task.title}" with ${name}`}><Play size={15} aria-hidden />Run</button>
      {asking && createPortal(<Modal title={`Let ${name} work here`} onClose={() => setAsking(false)}><div className="stack"><p>One step, once. After this, <b>Run</b> starts your agents right away, without Claude.</p><KeyForm submit="Connect and run" then={start} /></div></Modal>, document.body)}
    </>
  );
}
