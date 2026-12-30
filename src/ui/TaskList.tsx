import { useState } from 'react';
import { stageName } from '../../shared/tasks.js';
import { day, today } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { refresh, store } from '../lib/store.js';
import type { Task } from '../lib/types.js';
import { useTeam } from '../lib/team.js';
import { AgentIcon, attempt, Tag } from './bits.js';
import { RunTask, useRuns } from './RunTask.js';
import { TaskResult, useTaskLeads } from './TaskResult.js';
import { TaskForm } from './forms.js';

const RANK = { high: 0, medium: 1, low: 2 };
export const byUrgency = (a: Task, b: Task) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || RANK[a.priority] - RANK[b.priority];

export function TaskList({ tasks, showClient }: { tasks: Task[]; showClient?: boolean }) {
  const { nameOf } = useClientNames();
  const { agentName } = useTeam();
  const [editing, setEditing] = useState<Task | null>(null);
  const runs = useRuns(), leads = useTaskLeads();
  return (
    <div className="list">
      {tasks.map((t) => {
        const late = t.status !== 'done' && t.due_date && t.due_date < today();
        return (
          <div key={t.id} style={{ flexWrap: 'wrap' }}>
            <input type="checkbox" checked={t.status === 'done'} aria-label={`Done: ${t.title}`}
              onChange={(e) => attempt(async () => { await store.update('tasks', { id: t.id }, { status: e.target.checked ? 'done' : 'open' }); refresh('tasks'); })} />
            {t.agent_id && <AgentIcon id={t.agent_id} />}
            <div className="grow" style={{ flexBasis: 190 }}><b style={t.status === 'done' ? { textDecoration: 'line-through', opacity: 0.65 } : undefined}>{t.title}</b>
              <span className="muted small">{[showClient && nameOf(t.client_id), t.agent_id && agentName(t.agent_id), t.due_date && `Due ${day(t.due_date)}`, t.created_by === 'jarvis' && `Added by ${agentName('jarvis')}`].filter(Boolean).join(', ')}</span></div>
            {late && <Tag tone="bad">Overdue</Tag>}
            {t.status !== 'open' && t.status !== 'done' && <Tag tone={t.status === 'approved' ? 'good' : 'info'}>{stageName(t.status)}</Tag>}
            {t.priority === 'high' && t.status !== 'done' && <Tag tone="warn">High</Tag>}
            <TaskResult task={t} jobs={runs} leads={leads} />
            <RunTask task={t} jobs={runs} wide />
            <button className="btn plain" onClick={() => setEditing(t)}>Edit</button>
          </div>
        );
      })}
      {editing && <TaskForm task={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
