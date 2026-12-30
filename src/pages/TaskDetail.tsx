import { ArrowLeft, ArrowRight, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { nextStage, stageName } from '../../shared/tasks.js';
import { day, plural, when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { refresh, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Job, Lead, Task, WorkItem } from '../lib/types.js';
import { Empty, Head, Loading, Markdown, Notice, Panel, Tag } from '../ui/bits.js';
import { TaskForm } from '../ui/forms.js';
import { LeadTable } from '../ui/LeadTable.js';
import { RunTask } from '../ui/RunTask.js';
import { moveTask } from '../ui/TaskBoard.js';

const LOOK_AGAIN_MS = 15_000;

/** One task with everything the agent delivered for it: the summary, the leads and the messages to approve. */
export function TaskDetail() {
  const { id = '' } = useParams();
  const { data, error } = useTable<Task>('tasks', { order: 'created_at' });
  const jobs = useTable<Job>('agent_jobs', { eq: { task_id: id }, order: 'created_at' }).data;
  const found = useTable<Lead>('leads', { eq: { task_id: id }, order: 'created_at' });
  const drafts = useTable<WorkItem>('work_items', { eq: { agent_id: 'sales' }, order: 'created_at' }).data;
  const { nameOf } = useClientNames();
  const { agentName } = useTeam();
  const [editing, setEditing] = useState(false);
  const task = data?.find((t) => t.id === id), working = task?.status === 'in_progress';
  // While the agent works, new leads appear by themselves.
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => { if (!document.hidden) refresh('tasks', 'agent_jobs', 'leads', 'work_items'); }, LOOK_AGAIN_MS);
    return () => clearInterval(t);
  }, [working]);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  if (!task) return <Empty title="This task was not found."><Link className="btn" to="/tasks">Go to Tasks</Link></Empty>;
  const next = nextStage(task.status), done = jobs?.find((j) => j.status === 'done' && j.result), leads = found.data ?? [];
  const waiting = drafts?.filter((w) => w.status === 'pending' && leads.some((l) => l.id === w.lead_id)) ?? [];
  return (
    <>
      <Link to="/tasks" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All tasks</Link>
      <Head title={task.title} actions={<><button className="btn" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden />Edit task</button>{next && <button className="btn primary" onClick={() => moveTask(task.id, next.id)}>Move to {next.name}<ArrowRight size={16} aria-hidden /></button>}</>}>
        {[task.agent_id ? agentName(task.agent_id) : 'You', nameOf(task.client_id), task.due_date && `due ${day(task.due_date)}`].filter(Boolean).join(', ')}
      </Head>
      <div className="row"><Tag tone={task.status === 'approved' || task.status === 'done' ? 'good' : 'info'}>{stageName(task.status)}</Tag>{leads.length > 0 && <b>{plural(leads.length, 'lead')} saved</b>}</div>
      {task.details && task.details !== task.title && <p style={{ whiteSpace: 'pre-wrap' }}>{task.details}</p>}
      <RunTask task={task} jobs={jobs} />
      {done && <Panel title="What was done"><div className="pad stack"><Markdown text={done.result} /><p className="muted small">{agentName(done.agent_id)}, {when(done.finished_at ?? done.created_at)}</p></div></Panel>}
      {waiting.length > 0 && <Panel title="Messages waiting for your approval"><div className="list">{waiting.map((w) => <Link key={w.id} to={`/approvals?item=${w.id}`}><div className="grow"><b>{w.title}</b><span className="muted small">{w.summary}</span></div><ArrowRight size={16} aria-hidden /></Link>)}</div></Panel>}
      {found.error ? <Notice tone="bad">{found.error}</Notice> : leads.length > 0 && <LeadTable leads={leads} title="Leads" file={task.title} />}
      {!done && !leads.length && <div className="panel"><Empty title="Nothing delivered yet.">{task.agent_id ? 'The result and any leads appear here.' : 'This task is yours, so mark it done when you finish.'}</Empty></div>}
      {editing && <TaskForm task={task} onClose={() => setEditing(false)} />}
    </>
  );
}
