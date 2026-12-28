import { ArrowLeft, ArrowRight, Plus, Printer, ScrollText, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { monthFigures, monthName, monthStart, type Report as Row } from '../../shared/deals.js';
import type { MetricRow } from '../../shared/metrics.js';
import { useBusiness } from '../lib/deals.js';
import { metric, today } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client, Task, WorkItem } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag, toast } from '../ui/bits.js';
import { SendModal } from '../ui/deals.js';

const useClientList = () => useTable<Client>('clients', { order: 'name', ascending: true });

/** Collects the month's real figures and finished work into a draft. */
async function draftReport(c: Client, month: string) {
  const next = monthStart(month, -1), inside = (at?: string | null) => Boolean(at && new Date(at).toLocaleDateString('en-CA') >= month && new Date(at).toLocaleDateString('en-CA') < next);
  const [rows, tasks, drafts] = await Promise.all([
    store.list('metric_daily', { eq: { client_id: c.id }, gte: ['date', monthStart(month, 1)], order: 'date', ascending: true }) as Promise<MetricRow[]>,
    store.list('tasks', { eq: { client_id: c.id } }) as Promise<Task[]>, store.list('work_items', { eq: { client_id: c.id } }) as Promise<WorkItem[]>,
  ]);
  const done = [...tasks.filter((t) => t.status === 'done' && inside(t.done_at)), ...drafts.filter((w) => w.status === 'applied' && inside(w.decided_at))].map((x) => x.title);
  const made = await store.insert('reports', { client_id: c.id, month, summary: '', work_done: [...new Set(done)].join('\n'), next_steps: '', figures: monthFigures(rows, month, metric), status: 'draft' }) as Row;
  refresh('reports');
  return made;
}

export function Reports() {
  const go = useNavigate();
  const { data, error } = useTable<Row>('reports', { order: 'month' });
  const clients = useClientList();
  const [adding, setAdding] = useState(false);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !clients.data) return <Loading />;
  const last = monthStart(today(), 1);
  return (
    <>
      <Head title="Monthly reports" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />New report</button>}>What changed, what was done and what comes next, for each client.</Head>
      <Panel title="All reports" icon={ScrollText}>{!data.length ? <Empty title="No reports yet." /> : <div className="list">{data.map((r) => <Link key={r.id} to={`/reports/${r.id}`}><div className="grow"><b>{clients.data!.find((c) => c.id === r.client_id)?.name}</b><span className="muted small">{monthName(r.month)}</span></div><Tag tone={r.status === 'sent' ? 'good' : ''}>{r.status === 'sent' ? 'Sent' : 'Draft'}</Tag><ArrowRight size={16} aria-hidden /></Link>)}</div>}</Panel>
      {adding && <Modal title="New report" onClose={() => setAdding(false)}>
        <Form submit="Create draft" onSubmit={async (d) => {
          const have = data.find((r) => r.client_id === d.client_id && r.month === d.month);
          go(`/reports/${(have ?? await draftReport(clients.data!.find((c) => c.id === d.client_id)!, d.month)).id}`);
        }}><div className="two">
          <Field label="Client"><select name="client_id" required defaultValue=""><option value="" disabled>Choose a client</option>{clients.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Month"><select name="month">{[0, 1, 2, 3, 4, 5].map((n) => { const m = monthStart(last, n); return <option key={m} value={m}>{monthName(m)}</option>; })}</select></Field>
        </div></Form>
      </Modal>}
    </>
  );
}

export function Report() {
  const { id = '' } = useParams();
  const go = useNavigate();
  const { data, error } = useTable<Row>('reports', { eq: { id } });
  const clients = useClientList();
  const { business } = useBusiness();
  const [sending, setSending] = useState(false);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !clients.data) return <Loading />;
  const r = data[0], c = clients.data.find((x) => x.id === r?.client_id);
  if (!r || !c) return <Empty title="This report was not found."><Link className="btn" to="/reports">All reports</Link></Empty>;
  return (
    <>
      <Link to="/reports" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All reports</Link>
      <Head title={`${c.name}, ${monthName(r.month)}`} actions={<><Link className="btn" to={`/print/report/${r.id}`} target="_blank"><Printer size={16} aria-hidden />Open as PDF</Link><button className="btn primary" disabled={!r.summary} title={r.summary ? undefined : 'Write and save the summary first'} onClick={() => setSending(true)}><Send size={16} aria-hidden />Send</button></>}>{r.status === 'sent' ? 'Sent to the client' : 'Draft. Write the summary, save it, then send.'}</Head>
      <Panel title="Figures">{!r.figures.length ? <Empty title="No figures for this month.">Connect the client's accounts in <Link to={`/clients/${c.id}/data`}>Integrations</Link>, then delete this draft and make a new one.</Empty> : <FigureTable r={r} />}</Panel>
      <Panel title="In your words"><div className="pad">
        <Form submit="Save report" onSubmit={async (d) => { await store.update('reports', { id: r.id }, d); refresh('reports'); toast('Report saved'); }} extra={<button type="button" className="btn plain danger" onClick={() => { if (sure('Delete this report?')) void attempt(async () => { await store.remove('reports', r.id); refresh('reports'); go('/reports'); }, 'Report deleted'); }}>Delete</button>}>
          <Field label="Summary" hint="Two or three sentences: what changed and why it matters to them."><textarea name="summary" rows={4} maxLength={4000} defaultValue={r.summary} /></Field>
          <Field label="What we did" hint="One point on each line. Finished tasks are filled in for you."><textarea name="work_done" rows={6} maxLength={8000} defaultValue={r.work_done} /></Field>
          <Field label="What comes next"><textarea name="next_steps" rows={4} maxLength={4000} defaultValue={r.next_steps} /></Field>
        </Form>
      </div></Panel>
      {sending && <SendModal title="Send the report" attachment={`/print/report/${r.id}`} email={c.email} phone={c.phone} onClose={() => setSending(false)} onSent={async () => { await store.update('reports', { id: r.id }, { status: 'sent' }); refresh('reports'); }}
        start={{ subject: `Report for ${monthName(r.month)}`, body: `Hello${c.contact_name ? ` ${c.contact_name}` : ''},\n\nHere is your report for ${monthName(r.month)}.\n\n${r.summary}\n\nIs there anything you want us to look at next?\n\nThank you,\n${business.business_name}` }} />}
    </>
  );
}

export const FigureTable = ({ r }: { r: Row }) => (
  <div className="scroll"><table className="score"><thead><tr><th>Measure</th><th>{monthName(r.month)}</th><th>Month before</th><th>Change</th></tr></thead>
    <tbody>{r.figures.map((f) => <tr key={f.source + f.label}><th scope="row">{f.label} <span className="muted small">{f.source}</span></th><td data-l={monthName(r.month)} className="num">{f.value}</td><td data-l="Month before" className="num">{f.before || 'Not complete'}</td>
      <td data-l="Change" className={`num ${f.good == null ? 'muted' : f.good ? 'up' : 'down'}`}>{f.change == null ? 'Not compared' : Math.abs(f.change) < 0.005 ? 'Same' : `${f.change > 0 ? 'Up' : 'Down'} ${Math.abs(f.change * 100).toFixed(0)}%`}</td></tr>)}</tbody></table></div>
);
