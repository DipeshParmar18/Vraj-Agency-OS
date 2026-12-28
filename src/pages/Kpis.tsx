import { ChevronRight, ClipboardPlus, Plus, Target } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { SPECIALISTS } from '../../shared/agents.js';
import { goalReach, type GoalProgress } from '../../shared/health.js';
import { sourceById } from '../../shared/metrics.js';
import { AIM, SCORE_DAYS, scorecard } from '../../shared/scorecard.js';
import { metric, today } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { store, useQuery, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Task, WorkItem } from '../lib/types.js';
import { AgentIcon, Empty, Head, Loading, Modal, Notice, Panel, Stat, Tag, type Tone } from '../ui/bits.js';
import { GoalForm, TaskForm } from '../ui/forms.js';
import { byUrgency, TaskList } from '../ui/TaskList.js';

export const scoreTone = (n: number | null): Tone => (n == null ? '' : n >= 75 ? 'good' : n >= 50 ? 'warn' : 'bad');
const None = () => <span className="muted">No data</span>;
const Share = ({ value, aim }: { value: number | null; aim: number }) => (value == null ? <None /> : <b className={value >= aim ? 'up' : 'down'}>{Math.round(value * 100)}%</b>);

/** Scorecards for the specialists, worked out from goals, tasks and the owner's decisions. */
export function useScorecards(client = '') {
  const since = new Date(Date.now() - SCORE_DAYS * 86_400_000).toISOString();
  return useQuery(['goals', 'tasks', 'work_items', 'clients'], async () => {
    const [goals, tasks, drafts] = await Promise.all([store.rpc('goal_progress') as Promise<GoalProgress[]>, store.list('tasks', { order: 'created_at' }) as Promise<Task[]>, store.list('work_items', { order: 'created_at' }) as Promise<WorkItem[]>]);
    const own = <T extends { client_id: string | null }>(rows: T[]) => (client ? rows.filter((r) => r.client_id === client) : rows);
    return { cards: SPECIALISTS.map((a) => scorecard(a, { goals: own(goals), tasks: own(tasks), drafts: own(drafts) }, today(), since)), tasks: own(tasks) };
  }, client);
}

export function Kpis() {
  const { agentName } = useTeam();
  const { clients, nameOf } = useClientNames();
  const team = useTable<{ agent_id: string; enabled: boolean }>('agent_settings');
  const [client, setClient] = useState('');
  const [all, setAll] = useState(true);
  const [open, setOpen] = useState('');
  const [adding, setAdding] = useState<'task' | 'kpi' | null>(null);
  const { data, error } = useScorecards(client);
  const hasWork = (c: { score: number | null; openTasks: number; waiting: number; kpis: unknown[] }) => c.score != null || c.openTasks > 0 || c.waiting > 0 || c.kpis.length > 0;
  const cards = data?.cards ?? [], scored = cards.filter((c) => c.score != null);
  const shown = [...cards].filter((c) => all || hasWork(c)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const sum = (f: (c: (typeof cards)[number]) => number) => cards.reduce((n, c) => n + f(c), 0);
  const kpis = sum((c) => c.kpis.length), late = sum((c) => c.overdue);
  return (
    <>
      <Head title="Agent KPIs">Give each agent tasks and targets, then see who is on track. The score counts goals 60%, tasks on time 20% and work you approved 20%.</Head>
      <div className="row">
        <select aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button className="btn" onClick={() => setAdding('task')}><ClipboardPlus size={17} aria-hidden />Assign task</button>
        <button className="btn primary" onClick={() => setAdding('kpi')}><Plus size={17} aria-hidden />Add KPI</button>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : <>
        <div className="tiles">
          <Stat label="Average agent score" value={scored.length ? Math.round(scored.reduce((n, c) => n + c.score!, 0) / scored.length) : 'None yet'} />
          <Stat label="KPIs on target" value={`${sum((c) => c.onTarget)} of ${kpis}`} />
          <Stat label="Agent tasks overdue" value={late} tone={late ? 'bad' : ''} />
          <Stat label="Agents with work" value={`${cards.filter((c) => c.openTasks || c.waiting).length} of ${cards.length}`} />
        </div>
        <Panel title="Scorecards" icon={Target} actions={<label className="row small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show all agents</label>}>
          {!shown.length ? <Empty title="No agent has work yet.">Assign a task or add a KPI to start.</Empty> : (
            <div className="scroll"><table className="score">
              <thead><tr><th>Agent</th><th>Score</th><th>KPIs on target</th><th>Open tasks</th><th>On time <small>aim {AIM.onTime * 100}%</small></th><th>Approved <small>aim {AIM.approved * 100}%</small></th></tr></thead>
              <tbody>{shown.map((c) => {
                const agent = SPECIALISTS.find((a) => a.id === c.agent_id)!, on = open === c.agent_id;
                const mine = data.tasks.filter((t) => t.agent_id === c.agent_id && t.status !== 'done').sort(byUrgency);
                return (
                  <Fragment key={c.agent_id}>
                    <tr>
                      <th scope="row"><button className="who" aria-expanded={on} onClick={() => setOpen(on ? '' : c.agent_id)}><ChevronRight size={17} aria-hidden /><AgentIcon id={c.agent_id} /><span><b>{agentName(c.agent_id)}</b><span className="muted small">{agent.service}{team.data?.find((t) => t.agent_id === c.agent_id)?.enabled === false && ', switched off'}</span></span></button></th>
                      <td data-l="Score">{c.score == null ? <None /> : <Tag tone={scoreTone(c.score)}><b className="num">{c.score}</b></Tag>}</td>
                      <td data-l="KPIs on target" className="num">{c.kpis.length ? `${c.onTarget} of ${c.kpis.length}` : <span className="muted">None set</span>}</td>
                      <td data-l="Open tasks" className="num">{c.openTasks}{c.overdue > 0 && <b className="down small"> ({c.overdue} overdue)</b>}</td>
                      <td data-l="On time" className="num"><Share value={c.onTime} aim={AIM.onTime} /></td>
                      <td data-l="Approved" className="num"><Share value={c.approved} aim={AIM.approved} />{c.waiting > 0 && <span className="muted small">, {c.waiting} waiting</span>}</td>
                    </tr>
                    {on && <tr className="more"><td colSpan={6}>
                      <div className="split">
                        <div className="stack"><h3>KPIs, last {SCORE_DAYS} days</h3>
                          {c.kpis.length ? <div className="stack">{c.kpis.map((g) => <KpiBar key={g.client_id + g.source + g.metric} g={g} client={nameOf(g.client_id)} />)}</div>
                            : <p className="muted small">{agent.data.length ? 'Add a KPI to give this agent a target.' : 'No connected data measures this work yet, so the score uses tasks and approvals.'}</p>}</div>
                        <div className="stack"><h3>Open tasks</h3>{mine.length ? <div className="panel"><TaskList tasks={mine} showClient /></div> : <p className="muted small">No open tasks.</p>}</div>
                      </div>
                    </td></tr>}
                  </Fragment>
                );
              })}</tbody>
            </table></div>
          )}
        </Panel>
        <p className="muted small">Goals and approvals cover the last {SCORE_DAYS} days. "On time" looks at finished and late tasks that have a due date. Parts with no data are left out of the score. Set goals per client in <Link to="/clients">Clients</Link>.</p>
      </>}
      {adding === 'task' && <TaskForm clientId={client || undefined} agentId={open || undefined} onClose={() => setAdding(null)} />}
      {adding === 'kpi' && <Modal title="Add KPI" onClose={() => setAdding(null)}><div className="stack"><p className="muted">A KPI is a client goal. Google Ads goals count for {agentName('google_ads')}, Search Console for {agentName('seo')}, GA4 and Clarity for {agentName('analytics')}.</p><GoalForm clientId={client || undefined} onSaved={() => setAdding(null)} /></div></Modal>}
    </>
  );
}

function KpiBar({ g, client }: { g: GoalProgress; client: string }) {
  const src = sourceById(g.source), def = src?.metrics.find((m) => m.key === g.metric);
  if (!src || !def) return null;
  const reach = g.current == null ? 0 : goalReach(g);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row between small"><b>{client}, {def.label.toLowerCase()}</b><span className="num">{metric(g.current == null ? null : Number(g.current), def.format)} <span className="muted">of {metric(Number(g.target), def.format)}{def.lowerIsBetter ? ' or lower' : ''}</span></span></div>
      <div className="bar"><i className={reach >= 0.9 ? 'good' : reach >= 0.6 ? 'warn' : 'bad'} style={{ width: `${Math.min(100, reach * 100)}%` }} /></div>
    </div>
  );
}
