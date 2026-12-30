import { ArrowRight, Plus } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { nextStage, stageName, TASK_STAGES, type TaskStage } from '../../shared/tasks.js';
import { day, today } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { refresh, store } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Task } from '../lib/types.js';
import { AgentIcon, attempt, Tag } from './bits.js';
import { RunTask, useRuns } from './RunTask.js';
import { TaskResult, useTaskLeads } from './TaskResult.js';
import { TaskForm } from './forms.js';
import { byUrgency } from './TaskList.js';

const DONE_SHOWN = 15;
export const moveTask = (id: string, status: TaskStage) => attempt(async () => { await store.update('tasks', { id }, { status }); refresh('tasks'); }, `Moved to ${stageName(status)}`);

/** Tasks in columns, one for each stage. Drag a card, or press its button to move it one stage on. */
export function TaskBoard({ tasks, showClient, clientId }: { tasks: Task[]; showClient?: boolean; clientId?: string }) {
  const { nameOf } = useClientNames();
  const { agentName } = useTeam();
  const [editing, setEditing] = useState<Task | null>(null);
  const [adding, setAdding] = useState(false);
  const runs = useRuns(), leads = useTaskLeads();
  const [over, setOver] = useState<TaskStage | null>(null);
  const drop = (e: DragEvent, stage: TaskStage) => {
    e.preventDefault(); setOver(null);
    const t = tasks.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (t && t.status !== stage) void moveTask(t.id, stage);
  };
  return (
    <div className="board flow">
      {TASK_STAGES.map((s) => {
        const all = tasks.filter((t) => t.status === s.id).sort(s.id === 'done' ? (a, b) => (b.done_at ?? b.created_at).localeCompare(a.done_at ?? a.created_at) : byUrgency);
        const mine = s.id === 'done' ? all.slice(0, DONE_SHOWN) : all;
        return (
          <section key={s.id} aria-label={s.name} className={`s-${s.id} ${over === s.id ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(s.id); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={(e) => drop(e, s.id)}>
            <div><div className="row between"><h3>{s.name}</h3><span className="muted num small">{all.length}</span></div><span className="muted small">{s.hint}</span></div>
            {mine.map((t) => {
              const next = nextStage(t.status), late = t.status !== 'done' && t.due_date && t.due_date < today();
              return (
                <article key={t.id} className="taskcard" draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; }}>
                  <span role="button" tabIndex={0} className="title" onClick={() => setEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(t); } }}>{t.title}</span>
                  {showClient && <span className="muted small">{nameOf(t.client_id)}</span>}
                  <div className="row small">{t.due_date && <span className={late ? 'down' : 'muted'}>{late ? 'Late, ' : ''}{day(t.due_date)}</span>}{t.priority === 'high' && t.status !== 'done' && <Tag tone="warn">High</Tag>}</div>
                  <div className="row between by"><span className="row small">{t.agent_id ? <><AgentIcon id={t.agent_id} />{agentName(t.agent_id)}</> : 'You'}</span>
                    {next && <button className="btn plain icon" title={`Move to ${next.name}`} aria-label={`Move "${t.title}" to ${next.name}`} onClick={() => moveTask(t.id, next.id)}><ArrowRight size={17} /></button>}</div>
                  <TaskResult task={t} jobs={runs} leads={leads} />
                  <RunTask task={t} jobs={runs} />
                </article>
              );
            })}
            {all.length > mine.length && <span className="muted small">And {all.length - mine.length} older</span>}
            {s.id === 'open' && <button className="btn plain" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add task</button>}
          </section>
        );
      })}
      {editing && <TaskForm task={editing} onClose={() => setEditing(null)} />}
      {adding && <TaskForm clientId={clientId} onClose={() => setAdding(false)} />}
    </div>
  );
}
