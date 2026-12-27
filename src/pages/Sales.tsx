import { ArrowRight, Play, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { NURTURE, PARTS, QUALIFIED, readCheck, readLevels, verdict } from '../../shared/sales.js';
import { useAi } from '../lib/auth.js';
import { money, plural, today, when } from '../lib/format.js';
import { useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Lead, Task, WorkItem } from '../lib/types.js';
import { AgentIcon, Empty, Head, Loading, Notice, Panel, Tag, type Tone } from '../ui/bits.js';
import { FindBusinesses } from '../ui/FindBusinesses.js';
import { LeadForm, RunAgentForm, STAGES } from '../ui/forms.js';
import { byUrgency, TaskList } from '../ui/TaskList.js';

const TONES: Record<string, Tone> = { qualified: 'good', nurture: 'warn', missing: 'warn', skip: '' };
export function Standing({ lead }: { lead: Lead }) {
  const v = verdict(lead);
  return v ? <Tag tone={TONES[v.id]}>{v.label}, {lead.score}</Tag> : <Tag>Not scored</Tag>;
}

/** The one thing to do next with a lead, or null when it can wait. Lower ranks come first. */
function nextStep(l: Lead): { rank: number; text: string } | null {
  if (l.stage !== 'new') return null;
  const v = verdict(l);
  if (v?.id === 'qualified') return { rank: 0, text: 'Send the first message' };
  if (v?.id === 'missing') return { rank: 1, text: v.why };
  if (v) return null;
  return l.website && !readCheck(l.notes) ? { rank: 3, text: 'Check the website' } : { rank: 2, text: 'Score this lead' };
}

const useLeads = () => useTable<Lead>('leads', { order: 'created_at' });
const isOpen = (l: Lead) => !['won', 'lost'].includes(l.stage);
const byScore = (a: Lead, b: Lead) => (b.score ?? 0) - (a.score ?? 0);
const isQualified = (l: Lead) => isOpen(l) && verdict(l)?.id === 'qualified';

/** One row for each lead, with a short text that says what to do or why it is here. */
const LeadList = ({ rows }: { rows: { l: Lead; text: string }[] }) => (
  <div className="list">{rows.map(({ l, text }) => <Link key={l.id} to={`/sales/leads/${l.id}`}><div className="grow"><b>{l.name}</b><span className="muted small">{text}</span></div><Standing lead={l} /><ArrowRight size={16} aria-hidden /></Link>)}</div>
);

/** The start page of the section: Scarlet, and what to do next. */
export function Sales() {
  const { data, error } = useLeads();
  const { agentName } = useTeam();
  const ai = useAi();
  const [running, setRunning] = useState(false);
  const live = data?.filter(isOpen) ?? [];
  const steps = live.flatMap((l) => { const next = nextStep(l); return next ? [{ l, ...next }] : []; }).sort((a, b) => a.rank - b.rank || byScore(a.l, b.l));
  return (
    <>
      <Head title="Sales" actions={<>
        {ai && <button className="btn" onClick={() => setRunning(true)}><Play size={16} aria-hidden />Run {agentName('sales')}</button>}
        <Link className="btn primary" to="/sales/find"><Search size={16} aria-hidden />Find leads</Link>
      </>}>Find, check and qualify new clients for the agency.</Head>
      <div className="panel pad row" style={{ flexWrap: 'nowrap' }}>
        <AgentIcon id="sales" large />
        <div className="stack" style={{ gap: 4 }}><h2>{agentName('sales')}</h2>
          <p className="muted small">{ai ? 'Finds, checks and scores leads, then drafts messages for you to approve.' : 'No AI is connected, so you press the buttons for now. Finding, checking, scoring and first messages all work.'}</p>
          {data && <p className="num small"><b>{plural(live.length, 'open lead')}</b>, {live.filter(isQualified).length} qualified, {money(live.reduce((s, l) => s + Number(l.value), 0))} possible value</p>}</div>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : <Panel title="Next steps">
        {steps.length ? <LeadList rows={steps.slice(0, 25)} /> : <Empty title={live.length ? 'No lead needs you right now.' : 'No leads yet.'}>{live.length ? 'Find more businesses, or look at your follow-ups.' : 'Press Find leads to start.'}</Empty>}
      </Panel>}
      {running && <RunAgentForm agentId="sales" onClose={() => setRunning(false)} />}
    </>
  );
}

export function FindLeads() {
  const { data, error } = useLeads();
  return (
    <>
      <Head title="Find leads">Search a free map for businesses, and save the good ones as leads.</Head>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : <FindBusinesses leads={data} />}
    </>
  );
}

export function AllLeads() {
  const { data, error } = useLeads();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Head title="All leads" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add lead</button>}>Open a lead to check its website, score it and write to it.</Head>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : (
        <div className="board">{STAGES.map(([stage, label]) => {
          const mine = data.filter((l) => l.stage === stage);
          return <section key={stage} aria-label={label}><div className="row between"><h3>{label}</h3><span className="muted num small">{mine.length}</span></div>
            {mine.map((l) => <Link key={l.id} to={`/sales/leads/${l.id}`} className="lead"><b>{l.name}</b><span className="muted small">{[l.company !== l.name && l.company, l.interest].filter(Boolean).join(', ') || `Added ${when(l.created_at)}`}</span><div className="row between small"><span className="num">{Number(l.value) > 0 && money(l.value)}</span><Standing lead={l} /></div></Link>)}
          </section>;
        })}</div>
      )}
      {adding && <LeadForm onClose={() => setAdding(false)} />}
    </>
  );
}

export function Qualified() {
  const { data, error } = useLeads();
  const rows = data?.filter(isQualified).sort(byScore).map((l) => ({ l, text: `${STAGES.find(([s]) => s === l.stage)?.[1]}. ${readLevels(l.score_reason)?.note || l.interest}`.trim() })) ?? [];
  return (
    <>
      <Head title="Qualified">Leads worth your time, best score first.</Head>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : <Panel title="Qualified leads">
        {rows.length ? <LeadList rows={rows} /> : <Empty title="No qualified leads yet.">Check and score your leads first. The rules are below.</Empty>}
      </Panel>}
      <Rules />
    </>
  );
}

export function Messages() {
  const { data, error } = useLeads();
  const drafts = useTable<WorkItem>('work_items', { eq: { agent_id: 'sales' }, order: 'created_at' });
  const { agentName } = useTeam();
  const ready = data?.filter((l) => isQualified(l) && l.stage === 'new').sort(byScore).map((l) => ({ l, text: 'First message is ready to check and send' })) ?? [];
  const waiting = drafts.data?.filter((w) => w.status === 'pending' || w.status === 'approved') ?? [];
  return (
    <>
      <Head title="Messages">Check each message, change it in your own words, and send it yourself.</Head>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : <Panel title="First messages">
        {ready.length ? <LeadList rows={ready} /> : <Empty title="No first messages are ready.">A message is ready when a new lead is qualified.</Empty>}
      </Panel>}
      <Panel title={`Drafts from ${agentName('sales')}`}>{drafts.error ? <Notice tone="bad">{drafts.error}</Notice> : !drafts.data ? <Loading /> : !waiting.length ? <Empty title="No drafts yet.">They appear here once an AI is connected.</Empty> : (
        <div className="list">{waiting.map((w) => <Link key={w.id} to={`/approvals?item=${w.id}`}><div className="grow"><b>{w.title}</b><span className="muted small">{w.category}, {when(w.created_at)}</span></div><Tag tone={w.status === 'approved' ? 'good' : 'warn'}>{w.status === 'approved' ? 'Approved, ready to send' : 'Waiting for you'}</Tag><ArrowRight size={16} aria-hidden /></Link>)}</div>
      )}</Panel>
    </>
  );
}

export function FollowUps() {
  const tasks = useTable<Task>('tasks', { eq: { agent_id: 'sales' } });
  const open = tasks.data?.filter((t) => t.status !== 'done').sort(byUrgency) ?? [];
  const now = open.filter((t) => t.due_date && t.due_date <= today()), later = open.filter((t) => !now.includes(t));
  return (
    <>
      <Head title="Follow-ups">Who to contact again, and when.</Head>
      {tasks.error ? <Notice tone="bad">{tasks.error}</Notice> : !tasks.data ? <Loading /> : <>
        <Panel title="Today">{now.length ? <TaskList tasks={now} /> : <Empty title="Nobody to contact today." />}</Panel>
        <Panel title="Later">{later.length ? <TaskList tasks={later} /> : <Empty title="No later follow-ups.">One is added when you mark a first message as sent.</Empty>}</Panel>
      </>}
    </>
  );
}

const Rules = () => (
  <Panel title="Who is qualified">
    <div className="pad stack">
      <p>Every lead gets a score out of 100. The app and the Sales agent use the same rules.</p>
      <div className="rules">{PARTS.map((p) => <div key={p.id}><div className="row between"><b>{p.label}</b><span className="num muted">up to {p.points[2]}</span></div><ul className="small muted">{p.levels.map((l, i) => <li key={l}><span className="num">{p.points[i]}</span> {l}</li>)}</ul></div>)}</div>
      <ul className="stack" style={{ gap: 8, listStyle: 'none', padding: 0, margin: 0 }}>
        <li><Tag tone="good">Qualified</Tag> {QUALIFIED} or more. Contact now.</li>
        <li><Tag tone="warn">Nurture</Tag> {NURTURE} to {QUALIFIED - 1}. Keep in touch.</li>
        <li><Tag>Skip</Tag> Below {NURTURE}.</li>
      </ul>
      <Notice>A lead with no phone or email, or with no need we can fix, is never qualified, whatever its score.</Notice>
    </div>
  </Panel>
);
