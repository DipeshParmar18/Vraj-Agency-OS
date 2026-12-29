import { ArrowLeft, ChevronRight, ExternalLink, Lightbulb, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router';
import { agentById, serviceName } from '../../shared/agents.js';
import { goalReach } from '../../shared/health.js';
import { compare, daysAgo, sourceById, SOURCES, type MetricRow, type SourceId } from '../../shared/metrics.js';
import { useAi } from '../lib/auth.js';
import { day, metric, money, plural, when } from '../lib/format.js';
import { useClients, type FullClient as Full } from '../lib/hooks.js';
import { refresh, store, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Goal, Job, Task, WorkItem } from '../lib/types.js';
import { AgentIcon, attempt, Empty, Field, Form, HealthBar, Loading, Notice, Panel, Tag, toast, sure } from '../ui/bits.js';
import { Chart } from '../ui/Chart.js';
import { addStarterTasks, ClientForm, GoalForm, RunAgentForm, TaskForm } from '../ui/forms.js';
import { InsightList } from '../ui/InsightList.js';
import { TaskBoard } from '../ui/TaskBoard.js';
import { WebsiteCheck } from '../ui/WebsiteCheck.js';
import { StatusTag } from './Clients.js';
import { RunDetails } from '../ui/RunDetails.js';
import { JobTag } from './Home.js';
import { SourceList } from './Integrations.js';

const TABS = [['', 'Overview'], ['brief', 'Client brief'], ['performance', 'Performance and goals'], ['website', 'Website check'], ['work', 'Agents and drafts'], ['tasks', 'Tasks'], ['data', 'Integrations']] as const;

export function ClientDetail() {
  const { id = '', tab = '' } = useParams();
  const { data, error } = useClients();
  const ai = useAi();
  const { agentName } = useTeam();
  const go = useNavigate();
  const [open, setOpen] = useState<'edit' | 'run' | 'task' | null>(null);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const c = data.find((x) => x.id === id);
  if (!c) return <Empty title="This client was not found."><Link className="btn" to="/clients">All clients</Link></Empty>;
  const remove = () => {
    if (!sure(`Delete ${c.name}? This also deletes its tasks, drafts, goals and data. It cannot be undone.`)) return;
    void attempt(async () => { await store.remove('clients', c.id); refresh('clients', 'tasks', 'work_items'); go('/clients'); }, 'Client deleted');
  };
  return (
    <div className="client">
      <title>{`${c.name} | Vraj Digital Marketing Ai Agency`}</title>
      <aside className="stack">
        <Link to="/clients" className="row small quiet muted" style={{ gap: 5, justifySelf: 'start' }}><ArrowLeft size={15} aria-hidden />All clients</Link>
        <div className="panel profile">
          <span className="initials xl" aria-hidden>{c.name[0].toUpperCase()}</span>
          <div className="name"><h1>{c.name}</h1><p className="muted">{c.industry || 'No industry set'}</p>
            {c.website && <a href={c.website} target="_blank" rel="noopener noreferrer">{new URL(c.website).hostname}<ExternalLink size={14} aria-hidden /></a>}</div>
          <dl className="dl"><dt>Status</dt><dd><StatusTag status={c.status} /></dd><dt>Contract</dt><dd>{c.contract}</dd><dt>Monthly value</dt><dd className="num">{money(c.monthly_value)}</dd><dt>Managed by</dt><dd>{agentName('jarvis')}</dd><dt>Client since</dt><dd>{day(c.created_at)}</dd></dl>
          <div className="stack-s">
            {ai ? <button className="btn primary" onClick={() => setOpen('run')}><Play size={16} aria-hidden />Give an agent work</button> : <button className="btn primary" onClick={() => setOpen('task')}><Plus size={16} aria-hidden />Assign a task</button>}
            <div className="row" style={{ flexWrap: 'nowrap' }}><button className="btn" style={{ flex: 1 }} onClick={() => setOpen('edit')}><Pencil size={16} aria-hidden />Edit</button><button className="btn icon danger" aria-label={`Delete ${c.name}`} title="Delete client" onClick={remove}><Trash2 size={17} /></button></div>
          </div>
        </div>
      </aside>
      <div className="stack" style={{ gap: 20 }}>
      <nav className="tabs" aria-label="Client">{TABS.map(([t, label]) => <NavLink key={t} end to={`/clients/${id}${t && `/${t}`}`}>{label}</NavLink>)}</nav>
      {tab === '' && <Overview c={c} />}
      {tab === 'performance' && <Performance c={c} />}
      {tab === 'website' && <WebsiteCheck client={c} />}
      {tab === 'work' && <Work c={c} />}
      {tab === 'tasks' && <ClientTasks c={c} />}
      {tab === 'brief' && <Brief c={c} />}
      {tab === 'data' && <Panel title="Integrations for this client"><SourceList clientId={c.id} /></Panel>}
      {open === 'edit' && <ClientForm client={c} onClose={() => setOpen(null)} />}
      {open === 'task' && <TaskForm clientId={c.id} agentId={c.services[0]} onClose={() => setOpen(null)} />}
      {open === 'run' && <RunAgentForm clientId={c.id} agentId={c.services[0]} onClose={() => setOpen(null)} />}
      </div>
    </div>
  );
}

function Overview({ c }: { c: Full }) {
  const pending = useTable<WorkItem>('work_items', { eq: { client_id: c.id, status: 'pending' }, order: 'created_at' });
  const critical = c.insights.filter((i) => i.tone === 'bad').length;
  return (
    <>
      <section className="panel clip">
        <header><h2><Lightbulb size={19} aria-hidden />Client intelligence{critical > 0 && <Tag tone="bad">{critical} critical</Tag>}</h2><div className="meter"><HealthBar health={c.health} /></div></header>
        {c.insights.length ? <InsightList items={c.insights} /> : <Empty title="All clear.">Goals are on track, nothing is late and nothing is waiting.</Empty>}
      </section>
      <Panel title="Agents on this client" actions={<Link to={`/clients/${c.id}/work`}>See their work</Link>}><Crew c={c} /></Panel>
      <Panel title="Goals, last 30 days" actions={<Link to={`/clients/${c.id}/performance`}>Edit goals</Link>}>
        {!c.goals.length ? <Empty title="No goals yet.">Goals tell the AI team what to aim for.</Empty> : <div className="list">{c.goals.map((g) => <GoalRow key={g.source + g.metric} g={g} />)}</div>}
      </Panel>
      {c.waiting > 0 && <Panel title="Waiting for your decision">{!pending.data ? <Loading /> : <WorkList items={pending.data} none="No drafts are waiting for this client." />}</Panel>}
    </>
  );
}

/** The agents whose services this client buys, with what each has open. */
function Crew({ c }: { c: Full }) {
  const { agentName } = useTeam();
  const tasks = useTable<Task>('tasks', { eq: { client_id: c.id }, order: 'created_at' });
  if (!c.services.length) return <Empty title="No services chosen.">Press Edit and pick the services this client pays for. Each one brings its own agent.</Empty>;
  return <div className="crew">{c.services.map((s) => { const n = tasks.data?.filter((t) => t.agent_id === s && t.status !== 'done').length ?? 0; return agentById(s) && <div key={s}><AgentIcon id={s} /><div><b>{agentName(s)}</b><span className="muted small">{serviceName(s)}, {n ? plural(n, 'open task') : 'no open tasks'}</span></div></div>; })}</div>;
}

function GoalRow({ g }: { g: Full['goals'][number] }) {
  const src = sourceById(g.source), def = src?.metrics.find((m) => m.key === g.metric);
  if (!src || !def) return null;
  const reach = g.current == null ? 0 : goalReach(g);
  return (
    <div><div className="grow stack" style={{ gap: 7 }}>
      <div className="row between"><b>{def.label}</b><span className="num small">{metric(g.current == null ? null : Number(g.current), def.format)} <span className="muted">of {metric(Number(g.target), def.format)}{def.lowerIsBetter ? ' or lower' : ''}</span></span></div>
      <div className="bar"><i className={reach >= 0.9 ? 'good' : reach >= 0.6 ? 'warn' : 'bad'} style={{ width: `${Math.min(100, reach * 100)}%` }} /></div>
      <span className="muted small">{src.name}</span>
    </div></div>
  );
}

function Performance({ c }: { c: Full }) {
  const rows = useTable<MetricRow>('metric_daily', { eq: { client_id: c.id }, gte: ['date', daysAgo(65)], order: 'date', ascending: true });
  const goals = useTable<Goal>('goals', { eq: { client_id: c.id } });
  const [source, setSource] = useState<SourceId | null>(null);
  const [picked, setPicked] = useState('');
  if (rows.error) return <Notice tone="bad">{rows.error}</Notice>;
  if (!rows.data) return <Loading />;
  const has = SOURCES.filter((s) => rows.data!.some((r) => r.source === s.id));
  const active = has.find((s) => s.id === source) ?? has[0];
  const sum = active && compare(rows.data, active.id, 30);
  const def = sum?.metrics.find((m) => m.key === picked) ?? sum?.metrics[0];
  const points = def ? rows.data.filter((r) => r.source === active.id && r.metric === def.key).map((r) => ({ date: r.date, value: Number(r.value) })) : [];
  return (
    <div className="stack" style={{ gap: 22 }}>
      {!sum || !def ? <div className="panel"><Empty title="No data yet."><Link className="btn primary" to={`/clients/${c.id}/data`}>Connect a data source</Link></Empty></div> : (
        <section className="panel">
          <header><div className="seg" style={{ overflowX: 'auto', maxWidth: '100%' }}>{has.map((s) => <button key={s.id} aria-pressed={s.id === active.id} onClick={() => { setSource(s.id); setPicked(''); }}>{s.name}</button>)}</div>
            <span className="muted small">{day(sum.from)} to {day(sum.to)}, compared with the 30 days before</span></header>
          <div className="stats">{sum.metrics.map((m) => {
            const better = m.change != null && (m.lowerIsBetter ? m.change < 0 : m.change > 0);
            const neutral = m.key === 'cost' || !m.change;
            return <button key={m.key} aria-pressed={m.key === def.key} onClick={() => setPicked(m.key)}><span className="muted small">{m.label}</span><strong>{metric(m.current, m.format)}</strong><span className={`small num ${neutral ? 'muted' : better ? 'up' : 'down'}`}>{m.change == null ? 'No earlier data' : `${m.change > 0 ? 'Up' : m.change < 0 ? 'Down' : 'Same,'} ${Math.abs(m.change * 100).toFixed(0)}%`}</span></button>;
          })}</div>
          {points.length > 1 ? <Chart points={points} def={def} /> : <Empty title="The chart appears after two days of data." />}
        </section>
      )}
      <Panel title="Goals for each 30 days">
        {goals.data?.length ? <div className="list">{goals.data.map((g) => { const s = sourceById(g.source), m = s?.metrics.find((x) => x.key === g.metric); return s && m && <div key={g.id}><div className="grow"><b>{m.label}: {metric(Number(g.target), m.format)}{m.lowerIsBetter ? ' or lower' : ''}</b><span className="muted small">{s.name}</span></div><button className="btn plain" onClick={() => attempt(async () => { await store.remove('goals', g.id); refresh('goals'); }, 'Goal removed')}>Remove</button></div>; })}</div> : null}
        <div className="pad"><GoalForm clientId={c.id} goals={goals.data} /></div>
      </Panel>
    </div>
  );
}

function WorkList({ items, none }: { items: WorkItem[]; none: string }) {
  const { agentName } = useTeam();
  if (!items.length) return <Empty title={none} />;
  const label = { pending: ['', 'Waiting'], approved: ['info', 'Approved'], applied: ['good', 'Done'], rejected: ['bad', 'Rejected'] } as const;
  return <div className="list">{items.map((w) => <Link key={w.id} to={`/approvals?item=${w.id}`}><AgentIcon id={w.agent_id} /><div className="grow"><b>{w.title}</b><span className="muted small">{agentName(w.agent_id)}, {when(w.created_at)}</span></div><Tag tone={label[w.status][0]}>{label[w.status][1]}</Tag><ChevronRight size={17} aria-hidden /></Link>)}</div>;
}

function Work({ c }: { c: Full }) {
  const { agentName } = useTeam();
  const items = useTable<WorkItem>('work_items', { eq: { client_id: c.id }, order: 'created_at', limit: 200 });
  const jobs = useTable<Job>('agent_jobs', { eq: { client_id: c.id }, order: 'created_at', limit: 20 });
  return (
    <div className="cols">
      <Panel title="Drafts">{!items.data ? <Loading /> : <WorkList items={items.data} none="No drafts yet." />}</Panel>
      <Panel title="Runs">{!jobs.data ? <Loading /> : !jobs.data.length ? <Empty title="No runs yet." /> : <div className="list">{jobs.data.map((j) => <div key={j.id} style={{ alignItems: 'flex-start' }}><AgentIcon id={j.agent_id} /><div className="grow"><b>{agentName(j.agent_id)}</b><span className="muted small">{when(j.created_at)}</span>{(j.error || j.result) && <p className="small" style={{ marginTop: 4 }}>{j.error || j.result}</p>}<RunDetails job={j} /></div><JobTag job={j} /></div>)}</div>}</Panel>
    </div>
  );
}

function ClientTasks({ c }: { c: Full }) {
  const tasks = useTable<Task>('tasks', { eq: { client_id: c.id }, order: 'created_at' });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = async () => { setBusy(true); await attempt(async () => { await addStarterTasks(c); refresh('tasks'); }, 'Starter tasks added'); setBusy(false); };
  return (
    <>
      <div className="row between"><h2>Tasks</h2><button className="btn" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add task</button></div>
      {tasks.error ? <Notice tone="bad">{tasks.error}</Notice> : !tasks.data ? <Loading /> : tasks.data.length ? <TaskBoard tasks={tasks.data} clientId={c.id} />
        : <div className="panel"><Empty title="No tasks for this client.">Starter tasks cover the first two weeks of each service you chose.<button className="btn primary" disabled={busy} onClick={start}>{busy ? 'Adding' : 'Add starter tasks'}</button></Empty></div>}
      {adding && <TaskForm clientId={c.id} onClose={() => setAdding(false)} />}
    </>
  );
}

function Brief({ c }: { c: Full }) {
  return (
    <Panel title="Client brief"><div className="pad">
      <Form submit="Save brief" onSubmit={async (d) => { await store.update('clients', { id: c.id }, { brief: d.brief, notes: d.notes }); refresh('clients'); toast('Brief saved'); }}>
        <Field label="Goals, audience, tone and limits" hint="Every agent reads this first and follows it."><textarea name="brief" rows={11} defaultValue={c.brief} placeholder={'Goal: more enquiries for…\nBest customers: …\nTone: …\nNever: …'} /></Field>
        <Field label="Notes for the AI team" hint="Short-term things, such as an offer that ends this month."><textarea name="notes" rows={4} defaultValue={c.notes} /></Field>
      </Form>
    </div></Panel>
  );
}
