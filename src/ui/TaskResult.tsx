import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { plural } from '../lib/format.js';
import { useTable } from '../lib/store.js';
import type { Job, Lead, Task } from '../lib/types.js';

/** How many leads each task has brought in, read once for a whole list of tasks. */
export function useTaskLeads() {
  const { data } = useTable<Lead>('leads', { order: 'created_at' });
  const counts = new Map<string, number>();
  for (const l of data ?? []) if (l.task_id) counts.set(l.task_id, (counts.get(l.task_id) ?? 0) + 1);
  return counts;
}

/** A link to what the agent delivered, once there is something to see. */
export function TaskResult({ task, jobs, leads }: { task: Task; jobs?: Job[]; leads: Map<string, number> }) {
  const n = leads.get(task.id) ?? 0;
  if (!n && !jobs?.some((j) => j.task_id === task.id && j.status === 'done' && j.result)) return null;
  return <Link className="row small result" to={`/tasks/${task.id}`}>{n ? `See ${plural(n, 'lead')}` : 'See the result'}<ArrowRight size={15} aria-hidden /></Link>;
}
