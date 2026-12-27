import { ArrowRight, Play, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { NURTURE, PARTS, QUALIFIED, readCheck, verdict } from '../../shared/sales.js';
import { useAi } from '../lib/auth.js';
import { money, plural, when } from '../lib/format.js';
import { useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Lead, Task } from '../lib/types.js';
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

export function Sales() {
  const { data, error } = useTable<Lead>('leads', { order: 'created_at' });
  const tasks = useTable<Task>('tasks', { eq: { agent_id: 'sales' } });
  const { agentName } = useTeam();
  const ai = useAi();
  const [view, setView] = useState<'next' | 'all' | 'rules'>('next');
  const [open, setOpen] = useState<'new' | 'run' | 'find' | null>(null);
  const live = data?.filter((l) => !['won', 'lost'].includes(l.stage)) ?? [];
  const steps = live.flatMap((l) => { const next = nextStep(l); return next ? [{ l, ...next }] : []; }).sort((a, b) => a.rank - b.rank || (b.l.score ?? 0) - (a.l.score ?? 0));
  const followUps = tasks.data?.filter((t) => t.status !== 'done').sort(byUrgency) ?? [];
  const qualified = live.filter((l) => verdict(l)?.id === 'qualified').length;
  return (
    <>
      <Head title="Sales" actions={<>
        {ai && <button className="btn" onClick={() => setOpen('run')}><Play size={16} aria-hidden />Run {agentName('sales')}</button>}
        <button className="btn" disabled={!data} onClick={() => setOpen('new')}><Plus size={17} aria-hidden />Add lead</button>
        <button className="btn primary" disabled={!data} onClick={() => setOpen('find')}><Search size={16} aria-hidden />Find businesses</button>
      </>}>Find, check and qualify new clients for the agency.</Head>
      <div className="panel pad row" style={{ flexWrap: 'nowrap' }}>
        <AgentIcon id="sales" large />
        <div className="stack" style={{ gap: 4 }}><h2>{agentName('sales')}</h2>
          <p className="muted small">{ai ? 'Finds, checks and scores leads, then drafts messages for you to approve.' : 'No AI is connected, so you press the buttons for now. Finding, checking, scoring and first messages all work.'}</p>
          {data && <p className="num small"><b>{plural(live.length, 'open lead')}</b>, {qualified} qualified, {money(live.reduce((s, l) => s + Number(l.value), 0))} possible value</p>}</div>
      </div>
      <div className="seg" style={{ justifySelf: 'start', maxWidth: '100%', overflowX: 'auto' }}>
        {([['next', 'Next steps'], ['all', 'All leads'], ['rules', 'Who is qualified']] as const).map(([v, label]) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{label}</button>)}
      </div>
      {view === 'rules' ? <Rules /> : error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : view === 'all' ? (
        <div className="board">{STAGES.map(([stage, label]) => {
          const mine = data.filter((l) => l.stage === stage);
          return <section key={stage} aria-label={label}><div className="row between"><h3>{label}</h3><span className="muted num small">{mine.length}</span></div>
            {mine.map((l) => <Link key={l.id} to={`/sales/${l.id}`} className="lead"><b>{l.name}</b><span className="muted small">{[l.company !== l.name && l.company, l.interest].filter(Boolean).join(', ') || `Added ${when(l.created_at)}`}</span><div className="row between small"><span className="num">{Number(l.value) > 0 && money(l.value)}</span><Standing lead={l} /></div></Link>)}
          </section>;
        })}</div>
      ) : (
        <>
          <Panel title="Leads to work on">{!steps.length ? <Empty title={live.length ? 'No lead needs you right now.' : 'No leads yet.'}>{live.length ? 'Find more businesses, or look at the follow-ups below.' : 'Press Find businesses to start.'}</Empty> : (
            <div className="list">{steps.slice(0, 25).map(({ l, text }) => <Link key={l.id} to={`/sales/${l.id}`}><div className="grow"><b>{l.name}</b><span className="muted small">{text}</span></div><Standing lead={l} /><ArrowRight size={16} aria-hidden /></Link>)}</div>
          )}</Panel>
          <Panel title="Follow-ups">{tasks.error ? <Notice tone="bad">{tasks.error}</Notice> : !tasks.data ? <Loading /> : !followUps.length ? <Empty title="No follow-ups yet.">One is added when you mark a first message as sent.</Empty> : <TaskList tasks={followUps} />}</Panel>
        </>
      )}
      {open === 'run' && <RunAgentForm agentId="sales" onClose={() => setOpen(null)} />}
      {open === 'find' && <FindBusinesses leads={data ?? []} onClose={() => setOpen(null)} />}
      {open === 'new' && <LeadForm onClose={() => setOpen(null)} />}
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
