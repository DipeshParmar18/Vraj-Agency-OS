import { Play } from 'lucide-react';
import { useState } from 'react';
import { AGENTS, type Agent } from '../../shared/agents.js';
import { usd, when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { refresh, store, useQuery, useTable } from '../lib/store.js';
import type { AgentSetting, Job, Settings } from '../lib/types.js';
import { AgentIcon, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, Tag, toast } from '../ui/bits.js';
import { RunAgentForm } from '../ui/forms.js';
import { JobTag } from './Home.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Team() {
  const { data, error } = useTable<AgentSetting>('agent_settings');
  const jobs = useTable<Job>('agent_jobs', { order: 'created_at', limit: 30 });
  const settings = useTable<Settings>('settings');
  const spend = useQuery(['agent_jobs'], () => store.rpc('ai_spend_this_month') as Promise<number>);
  const { nameOf } = useClientNames();
  const [run, setRun] = useState<string | null>(null);
  const [edit, setEdit] = useState<Agent | null>(null);
  const budget = Number(settings.data?.[0]?.monthly_ai_budget_usd ?? 0), spent = Number(spend.data ?? 0);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const of = (id: string) => data.find((s) => s.agent_id === id);
  return (
    <>
      <Head title="AI team" actions={spend.data != null && <div style={{ width: 280 }} className="stack"><div className="row between small"><span className="muted">AI cost this month</span><b className="num">{usd(spent)} of {usd(budget)}</b></div><div className="bar"><i className={spent >= budget ? 'bad' : spent > budget * 0.8 ? 'warn' : 'good'} style={{ width: `${budget ? Math.min(100, (spent / budget) * 100) : 100}%` }} /></div></div>}>
        Each agent has one job. They draft, and nothing goes live without you.
      </Head>
      <div className="grid">{AGENTS.map((a) => {
        const s = of(a.id), working = jobs.data?.some((j) => j.agent_id === a.id && (j.status === 'running' || j.status === 'queued'));
        const schedule = !s?.enabled ? 'Switched off' : s.schedule === 'off' ? 'Runs when you ask' : s.schedule === 'daily' ? 'Runs every day' : `Runs every ${DAYS[a.weekday]}`;
        return (
          <article key={a.id} className="panel pad stack">
            <div className="row" style={{ flexWrap: 'nowrap' }}><AgentIcon id={a.id} /><div style={{ flex: 1, minWidth: 0 }}><h2>{a.name}</h2><span className="muted small">{a.role}</span></div>{working && <Tag tone="info">Working</Tag>}</div>
            <div className="row between"><span className="small muted">{schedule}</span><div className="row" style={{ gap: 4 }}><button className="btn plain" onClick={() => setEdit(a)}>Set up</button><button className="btn" disabled={!s?.enabled} onClick={() => setRun(a.id)}><Play size={15} aria-hidden />Run</button></div></div>
          </article>
        );
      })}</div>
      <Panel title="Recent runs">{!jobs.data ? <Loading /> : !jobs.data.length ? <Empty title="No runs yet." /> : <div className="list">{jobs.data.map((j) => <div key={j.id} style={{ alignItems: 'flex-start' }}><AgentIcon id={j.agent_id} /><div className="grow"><b>{AGENTS.find((a) => a.id === j.agent_id)?.name}, {nameOf(j.client_id)}</b><span className="muted small">{when(j.created_at)}</span>{(j.error || (j.result && j.agent_id !== 'jarvis')) && <p className="small" style={{ marginTop: 4 }}>{j.error || j.result}</p>}</div><JobTag job={j} /></div>)}</div>}</Panel>
      {run && <RunAgentForm agentId={run} onClose={() => setRun(null)} />}
      {edit && (
        <Modal title={`Set up ${edit.name}`} onClose={() => setEdit(null)}>
          <Form submit="Save" onSubmit={async (d) => { await store.update('agent_settings', { agent_id: edit.id }, { enabled: d.enabled === 'on', schedule: d.schedule, instructions: d.instructions }); refresh('agent_settings'); toast('Saved'); setEdit(null); }}>
            <label className="check"><input type="checkbox" name="enabled" defaultChecked={of(edit.id)?.enabled} />This agent can work</label>
            <Field label="Schedule" hint={edit.perClient ? 'Runs once for each active client that has this service.' : undefined}><select name="schedule" defaultValue={of(edit.id)?.schedule}><option value="off">Only when I ask</option><option value="weekly">Every {DAYS[edit.weekday]}</option><option value="daily">Every day</option></select></Field>
            <Field label="Your instructions" hint="Added to everything this agent does."><textarea name="instructions" rows={6} maxLength={6000} defaultValue={of(edit.id)?.instructions} /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
