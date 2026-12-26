import { ArrowUp, ChevronRight, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAi } from '../lib/auth.js';
import { when } from '../lib/format.js';
import { useClientNames, useClients } from '../lib/hooks.js';
import { api, refresh, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Job, Task, WorkItem } from '../lib/types.js';
import { AgentIcon, attempt, Empty, Head, HealthBar, Loading, Markdown, Panel, Tag } from '../ui/bits.js';
import { byUrgency, TaskList } from '../ui/TaskList.js';

export function Home() {
  const { agentName } = useTeam();
  const chief = agentName('jarvis');
  const ai = useAi();
  const go = useNavigate();
  const [ask, setAsk] = useState('');
  const clients = useClients();
  const { nameOf } = useClientNames();
  const pending = useTable<WorkItem>('work_items', { eq: { status: 'pending' } });
  const jobs = useTable<Job>('agent_jobs', { order: 'created_at', limit: 30 });
  const briefings = useTable<Job>('agent_jobs', { eq: { agent_id: 'jarvis', status: 'done' }, order: 'created_at', limit: 1 });
  const tasks = useTable<Task>('tasks', { order: 'created_at' });
  const briefing = briefings.data?.[0];
  const writing = jobs.data?.some((j) => j.agent_id === 'jarvis' && (j.status === 'queued' || j.status === 'running'));
  const top = [...pending.data ?? []].sort((a, b) => b.impact - a.impact || a.effort - b.effort).slice(0, 5);
  const urgent = (tasks.data ?? []).filter((t) => t.status !== 'done').sort(byUrgency).slice(0, 5);
  const active = clients.data?.filter((c) => c.status === 'active' || c.status === 'onboarding') ?? [];
  const submit = (e: FormEvent) => { e.preventDefault(); if (ask.trim()) go('/jarvis', { state: { ask: ask.trim() } }); };

  return (
    <>
      <Head title="Command center" />
      <section className="brief" aria-label={`Briefing from ${chief}`}>
        <span className={`orb ${writing ? 'busy' : ''}`} aria-hidden />
        <div className="stack">
          <div className="row between"><h2>{chief}</h2>
            <div className="row small muted">{briefing?.finished_at && when(briefing.finished_at)}
              <button className="btn plain" disabled={writing || !ai} onClick={() => attempt(async () => { await api('agents', { agent_id: 'jarvis', client_id: null, instruction: '' }); refresh('agent_jobs'); }, `${chief} is writing a new briefing`)}><RefreshCw size={15} aria-hidden />{writing ? 'Writing' : 'New briefing'}</button>
            </div></div>
          {briefing ? <Markdown text={briefing.result} /> : <p className="muted">{ai ? 'No briefing yet. Add your first client and connect its data, then ask for one.' : `${chief} can write briefings and answer questions once an AI is connected.`}</p>}
        </div>
        <form className="composer" style={{ maxWidth: 'none' }} onSubmit={submit}>
          <input aria-label={`Ask ${chief}`} placeholder={`Ask ${chief} anything about your agency`} disabled={!ai} value={ask} onChange={(e) => setAsk(e.target.value)} />
          <button className="btn primary icon" aria-label="Send" disabled={!ask.trim()}><ArrowUp size={18} /></button>
        </form>
      </section>

      <div className="cols">
        <div className="stack" style={{ gap: 22 }}>
          <Panel title="Waiting for your decision" actions={<Link to="/approvals">See all{pending.data?.length ? ` ${pending.data.length}` : ''}</Link>}>
            {!pending.data ? <Loading /> : !top.length ? <Empty title="Nothing is waiting.">New drafts from the AI team appear here.</Empty> : (
              <div className="list">{top.map((w) => (
                <Link key={w.id} to={`/approvals?item=${w.id}`}><AgentIcon id={w.agent_id} /><div className="grow"><b>{w.title}</b><span className="muted small">{agentName(w.agent_id)}, {nameOf(w.client_id)}, {when(w.created_at)}</span></div><ChevronRight size={17} aria-hidden /></Link>
              ))}</div>)}
          </Panel>
          <Panel title="Next tasks" actions={<Link to="/tasks">All tasks</Link>}>
            {!tasks.data ? <Loading /> : urgent.length ? <TaskList tasks={urgent} showClient /> : <Empty title="No open tasks." />}
          </Panel>
        </div>
        <div className="stack" style={{ gap: 22 }}>
          <Panel title="Client health" actions={<Link to="/clients">All clients</Link>}>
            {clients.error ? <Empty title={clients.error} /> : !clients.data ? <Loading /> : !active.length ? <Empty title="No clients yet."><Link className="btn primary" to="/clients">Add a client</Link></Empty> : (
              <div className="list">{[...active].sort((a, b) => (a.health.score ?? 101) - (b.health.score ?? 101)).slice(0, 6).map((c) => (
                <Link key={c.id} to={`/clients/${c.id}`}><div className="grow stack" style={{ gap: 7 }}><b>{c.name}</b><HealthBar health={c.health} />{c.health.reasons[0] && <span className="muted small">{c.health.reasons[0]}</span>}</div></Link>
              ))}</div>)}
          </Panel>
          <Panel title="Recent agent work" actions={<Link to="/team">AI team</Link>}>
            {!jobs.data ? <Loading /> : !jobs.data.length ? <Empty title="No runs yet." /> : (
              <div className="list">{jobs.data.slice(0, 5).map((j) => (
                <div key={j.id}><AgentIcon id={j.agent_id} /><div className="grow"><b>{agentName(j.agent_id)}</b><span className="muted small">{nameOf(j.client_id)}, {when(j.created_at)}</span></div><JobTag job={j} /></div>
              ))}</div>)}
          </Panel>
        </div>
      </div>
    </>
  );
}

export const JobTag = ({ job }: { job: Job }) => job.status === 'done' ? <Tag tone="good">Done</Tag> : job.status === 'failed' ? <Tag tone="bad">Failed</Tag> : <Tag tone="info">{job.status === 'running' ? 'Working' : 'Queued'}</Tag>;
