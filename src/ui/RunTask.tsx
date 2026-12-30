import { Play } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { claudeQueued, claudeWorks } from '../../shared/tasks.js';
import { useStarts } from '../lib/auth.js';
import { api, refresh, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Job, Task } from '../lib/types.js';
import { KeyForm } from './KeyForm.js';
import { attempt, Modal, Tag, toast } from './bits.js';
import { RunDetails } from './RunDetails.js';

/** The newest runs, read once for a whole list of tasks. */
export const useRuns = () => useTable<Job>('agent_jobs', { order: 'created_at', limit: 100 }).data;

/** Claude looks for new work once an hour, from 6 AM to midnight in India. Gemini starts at once. */
export const startedText = (name: string, queued?: boolean) => (queued ? `${name} starts within the hour, or after 6 AM if it is night. You have nothing else to do.` : `${name} started. The task moves to Review when it is done.`);

/** Starts the task's agent with one press. If nothing can start yet, it asks for the one step that is missing, and then starts. */
export function RunTask({ task, jobs, wide }: { task: Task; jobs?: Job[]; wide?: boolean }) {
  const { agentName } = useTeam();
  const starts = useStarts();
  const [asking, setAsking] = useState(false);
  const last = jobs?.find((j) => j.task_id === task.id);
  const box = wide ? { flexBasis: '100%' } : undefined; // a line of its own in a list
  if (task.agent_id && task.status === 'review' && last) return <div style={box}><RunDetails job={last} /></div>;
  if (!task.agent_id || (task.status !== 'open' && task.status !== 'in_progress')) return null;
  if (last?.status === 'queued' || last?.status === 'running') return <div className="stack" style={{ gap: 6, ...box }}><div className="row"><Tag tone="info">Working</Tag></div><RunDetails job={last} /></div>;
  if (claudeWorks(task) || claudeQueued(task)) return <div className="row" style={box}><Tag tone="info">{claudeQueued(task) ? 'In line for Claude' : 'Claude is working'}</Tag></div>;
  const name = agentName(task.agent_id);
  const start = () => api<{ queued?: boolean }>('agents', { task_id: task.id });
  const run = () => (starts ? attempt(async () => { const { queued } = await start(); refresh('tasks', 'agent_jobs'); toast(startedText(name, queued)); }) : setAsking(true));
  return (
    <>
      {last?.status === 'failed' && <span className="down small">{last.error}</span>}
      <button type="button" className="btn" onClick={run} aria-label={`Run "${task.title}" with ${name}`}><Play size={15} aria-hidden />Run</button>
      {asking && createPortal(<Modal title={`Let ${name} work here`} onClose={() => setAsking(false)}><div className="stack"><p>One setup, once. After this, your agents start by themselves when you assign a task.</p><KeyForm submit="Connect and run" then={start} /></div></Modal>, document.body)}
    </>
  );
}
