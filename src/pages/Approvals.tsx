import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAi } from '../lib/auth.js';
import { when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { api, refresh, store, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { WorkItem } from '../lib/types.js';
import { AgentIcon, attempt, Empty, Head, Loading, Markdown, Notice, Tag, toast } from '../ui/bits.js';

const VIEWS = [['pending', 'Waiting'], ['approved', 'Approved'], ['applied', 'Done'], ['rejected', 'Rejected']] as const;
const level = (n: number) => (n >= 4 ? 'High' : n === 3 ? 'Medium' : 'Low');

export function Approvals() {
  const [q, setQ] = useSearchParams();
  const { nameOf } = useClientNames();
  const all = useTable<WorkItem>('work_items', { order: 'created_at', limit: 500 });
  const wanted = all.data?.find((w) => w.id === q.get('item'));
  const [picked, setPicked] = useState<WorkItem['status'] | null>(null);
  const view = picked ?? wanted?.status ?? 'pending';
  const items = (all.data ?? []).filter((w) => w.status === view).sort((a, b) => (view === 'pending' ? b.impact - a.impact || a.effort - b.effort : 0));
  const item = items.find((w) => w.id === q.get('item')) ?? items[0];
  return (
    <>
      <Head title="Approvals">The AI team prepares the work. You decide what goes ahead.</Head>
      <div className="seg" style={{ justifySelf: 'start', maxWidth: '100%', overflowX: 'auto' }}>
        {VIEWS.map(([v, label]) => <button key={v} aria-pressed={v === view} onClick={() => { setPicked(v); setQ({}); }}>{label} <span className="num">{all.data?.filter((w) => w.status === v).length ?? ''}</span></button>)}
      </div>
      {all.error ? <Notice tone="bad">{all.error}</Notice> : !all.data ? <Loading /> : !item ? <div className="panel"><Empty title={view === 'pending' ? 'Nothing is waiting for you.' : 'Nothing here yet.'}>{view === 'pending' && 'Give an agent some work, or wait for its next scheduled run.'}</Empty></div> : (
        <div className="review">
          <div className="panel list">
            {items.map((w) => <button key={w.id} aria-current={w.id === item.id} onClick={() => { setQ({ item: w.id }); if (innerWidth <= 1020) setTimeout(() => document.querySelector('.reader')?.scrollIntoView({ block: 'start' }), 50); }}><AgentIcon id={w.agent_id} /><div className="grow"><b>{w.title}</b><span className="muted small">{nameOf(w.client_id)}, {when(w.created_at)}</span></div></button>)}
          </div>
          <Reader key={item.id} item={item} client={nameOf(item.client_id)} />
        </div>
      )}
    </>
  );
}

function Reader({ item, client }: { item: WorkItem; client: string }) {
  const ai = useAi();
  const { agentName } = useTeam();
  const [asking, setAsking] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (status: WorkItem['status'], ok: string) => {
    setBusy(true);
    await attempt(async () => { await store.update('work_items', { id: item.id }, { status, decided_at: new Date().toISOString(), ...(status === 'rejected' && feedback ? { feedback } : {}) }); refresh('work_items'); }, ok);
    setBusy(false);
  };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`# ${item.title}\n\n${item.content}\n`], { type: 'text/markdown' }));
    a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <article className="panel reader">
      <div className="body stack">
        <div className="row"><Tag>{item.category}</Tag><Tag tone={item.impact >= 4 ? 'good' : ''}>{level(item.impact)} impact</Tag><Tag>{level(item.effort)} effort</Tag></div>
        <div><h2 style={{ fontSize: 21, letterSpacing: '-0.015em' }}>{item.title}</h2><p className="muted small" style={{ marginTop: 5 }}>{agentName(item.agent_id)} for {client}, {when(item.created_at)}</p></div>
        {item.summary && <p>{item.summary}</p>}
        {item.feedback && <Notice>Your feedback: {item.feedback}</Notice>}
        <hr style={{ width: '100%', border: 0, borderTop: '1px solid var(--line)' }} />
        <Markdown text={item.content} />
      </div>
      <footer>
        {item.status === 'pending' && asking && <textarea autoFocus aria-label="What should change?" placeholder="What should change? The agent learns from this." maxLength={4000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}
        <div className="row between">
          <div className="row">
            {item.status === 'pending' && !asking && <><button className="btn primary" disabled={busy} onClick={() => decide('approved', 'Approved')}><Check size={17} aria-hidden />Approve</button><button className="btn" onClick={() => setAsking(true)}>Ask for changes</button><button className="btn plain danger" disabled={busy} onClick={() => decide('rejected', 'Rejected')}>Reject</button></>}
            {item.status === 'pending' && asking && <><button className="btn primary" disabled={!ai || busy || feedback.trim().length < 3} onClick={async () => { setBusy(true); await attempt(async () => { await api('agents', { revise: item.id, feedback: feedback.trim() }); refresh('work_items', 'agent_jobs'); }, 'Sent back. A new version will appear here.'); setBusy(false); }}>Send back</button><button className="btn plain" onClick={() => setAsking(false)}>Cancel</button></>}
            {item.status === 'approved' && <button className="btn primary" disabled={busy} onClick={() => decide('applied', 'Marked as done')}><Check size={17} aria-hidden />Mark as done</button>}
            {(item.status === 'rejected' || item.status === 'applied') && <button className="btn" disabled={busy} onClick={() => decide('pending', 'Moved back to Waiting')}>Move back to Waiting</button>}
          </div>
          <div className="row" style={{ gap: 2 }}>
            <button className="btn plain" onClick={() => attempt(async () => { await navigator.clipboard.writeText(item.content); toast('Copied'); })}><Copy size={16} aria-hidden />Copy</button>
            <button className="btn plain icon" aria-label="Download as a text file" onClick={save}><Download size={16} /></button>
          </div>
        </div>
        {item.status === 'approved' && <p className="muted small">Copy this into the ad account, website or email. Then mark it as done.</p>}
      </footer>
    </article>
  );
}
