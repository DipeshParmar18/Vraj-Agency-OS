import { Globe, Plus } from 'lucide-react';
import { useState } from 'react';
import type { AgentId } from '../../shared/agents.js';
import { agentsFor, FIX_TITLE, fixTask, PROBLEMS, type WebsiteReport } from '../../shared/website.js';
import { useStarts } from '../lib/auth.js';
import { plural, when } from '../lib/format.js';
import { api, refresh, store, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Client, Task, WebsiteCheck as Saved } from '../lib/types.js';
import { AgentIcon, attempt, Empty, Loading, Notice, Panel, Tag, toast } from './bits.js';
import { startAssigned } from './forms.js';

/** A free check of a client's whole website, with one button that hands the fixes to the right agent. */
export function WebsiteCheck({ client }: { client: Client }) {
  const saved = useTable<Saved>('source_snapshots', { eq: { client_id: client.id, source: 'website' } });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async () => {
    setBusy(true); setProblem('');
    try { await api('site-check', { client_id: client.id }); refresh('source_snapshots'); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  };
  const last = saved.data?.[0], report = last?.payload.website === client.website ? last.payload : undefined;
  const button = <button className="btn primary" disabled={busy} onClick={run}><Globe size={16} aria-hidden />{busy ? 'Checking' : report ? 'Check again' : 'Check website'}</button>;
  if (!client.website) return <div className="panel"><Empty title="No website is saved.">Press Edit and add the website of this client.</Empty></div>;
  return (
    <>
      <Panel title="Website check" actions={report && button}>
        {(problem || saved.error || busy) && <div className="pad stack">{problem || saved.error ? <Notice tone="bad">{problem || saved.error}</Notice> : <Notice>Reading the website. This can take a minute or two, so keep this page open.</Notice>}</div>}
        {saved.error ? null : !saved.data ? <Loading /> : !report ? <Empty title="Find what to fix on this website.">Reads up to 15 pages, for free. It needs no AI.{button}</Empty>
          : <div className="pad stack-s"><p><b>{report.problems.length ? `${plural(report.problems.length, 'problem')} found on ${plural(report.pages.length, 'page')}.` : `No problems found on ${plural(report.pages.length, 'page')}.`}</b></p><p className="muted small">Checked {when(last!.captured_at)}. A check like this can miss things, so look at the page before you tell the client.</p></div>}
      </Panel>
      {report && <>{agentsFor(report).map((id) => <Fixes key={id} client={client} report={report} agent={id} />)}<Pages report={report} /></>}
    </>
  );
}

function Fixes({ client, report, agent }: { client: Client; report: WebsiteReport; agent: AgentId }) {
  const { agentName } = useTeam();
  const starts = useStarts();
  const tasks = useTable<Task>('tasks', { eq: { client_id: client.id }, order: 'created_at' });
  const [busy, setBusy] = useState(false);
  const made = tasks.data?.some((t) => t.title === FIX_TITLE && t.agent_id === agent && t.status !== 'done');
  const give = async () => {
    setBusy(true);
    await attempt(async () => {
      const { id } = await store.insert('tasks', { ...fixTask(report, agent), client_id: client.id }) as { id: string };
      refresh('tasks');
      if (starts) await startAssigned(id, agentName(agent)); else toast(`Task added for ${agentName(agent)}. Find it in Tasks.`);
    });
    setBusy(false);
  };
  return (
    <section className="panel">
      <header><div className="row"><AgentIcon id={agent} /><h2>For {agentName(agent)}</h2></div>{made ? <Tag tone="good">Task added</Tag> : <button className="btn" disabled={busy || !tasks.data} onClick={give}><Plus size={16} aria-hidden />Make a task</button>}</header>
      <div className="list">{report.problems.filter((p) => PROBLEMS[p.id].agent === agent).map((p) => (
        <div key={p.id}><div className="grow"><b>{PROBLEMS[p.id].label}</b><span className="muted small">{PROBLEMS[p.id].fix}</span>
          {p.where.length > 0 && <p className="small where">{p.where.join(', ')}</p>}</div>
          <Tag tone={PROBLEMS[p.id].big ? 'bad' : 'warn'}>{PROBLEMS[p.id].big ? 'Fix first' : 'Improve'}</Tag></div>))}
      </div>
    </section>
  );
}

const Pages = ({ report }: { report: WebsiteReport }) => (
  <Panel title="Pages read">
    <div className="list">{report.pages.map((p) => <div key={p.path}><div className="grow"><b>{p.path}</b><span className="muted small">{p.status >= 400 ? 'Does not open' : `${p.title || 'No title'}, ${plural(p.words, 'word')}`}</span></div></div>)}</div>
    <div className="pad stack-s"><b className="small">Not checked</b>{report.not_checked.map((n) => <span key={n} className="muted small">{n}</span>)}</div>
  </Panel>
);
