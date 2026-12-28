import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { addDays, daysBetween, longDate, termEnd, type Agreement, type ChecklistItem } from '../../shared/deals.js';
import { startChecklist, useInvoices } from '../lib/deals.js';
import { exact, plural, today } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag } from '../ui/bits.js';
import { Ticks } from './Onboarding.js';

/** How long before the end date an agreement asks for a decision. */
export const RENEW_DAYS = 45;
/** Signed agreements that end soon, or have ended, with no newer one for the client. */
export const endingSoon = (list: Agreement[], now: string) => list.filter((a) => a.status === 'signed' && a.end_date && daysBetween(now, a.end_date) <= RENEW_DAYS
  && !list.some((b) => b.client_id === a.client_id && b.start_date > a.start_date && b.status !== 'ended'));

export function Renewals() {
  const go = useNavigate();
  const agreements = useTable<Agreement>('agreements', { order: 'end_date', ascending: true }), clients = useTable<Client>('clients', { order: 'name', ascending: true }), steps = useTable<ChecklistItem>('checklist_items', { eq: { phase: 'closing' } });
  const { data: invoices, error: moneyError } = useInvoices();
  const [renew, setRenew] = useState<Agreement | null>(null), [closing, setClosing] = useState(false);
  const error = agreements.error || clients.error || steps.error || moneyError;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!agreements.data || !clients.data || !steps.data || !invoices) return <Loading />;
  const now = today(), nameOf = (id: string) => clients.data!.find((c) => c.id === id)?.name;
  const soon = endingSoon(agreements.data, now);
  const leaving = clients.data.filter((c) => c.status !== 'ended' && steps.data!.some((s) => s.client_id === c.id));
  const startClosing = (id: string) => attempt(() => startChecklist(id, 'closing'), 'Closing checklist added below');
  return (
    <>
      <Head title="Renew or close" actions={<button className="btn" onClick={() => setClosing(true)}>Close a project</button>}>Decide early, and finish cleanly with the final payment in.</Head>
      <Panel title="Agreements ending soon" icon={RefreshCw}>{!soon.length ? <Empty title="Nothing ends in the next 45 days." /> : <div className="list">{soon.map((a) => { const left = daysBetween(now, a.end_date!); return (
        <div key={a.id} style={{ flexWrap: 'wrap' }}><div className="grow" style={{ minWidth: 190 }}><b>{nameOf(a.client_id)}</b><span className="muted small">{a.title}, ends {longDate(a.end_date!)}</span></div><Tag tone={left < 0 ? 'bad' : 'warn'}>{left < 0 ? 'Ended' : left === 0 ? 'Ends today' : `${plural(left, 'day')} left`}</Tag>
          <div className="row"><button className="btn" onClick={() => startClosing(a.client_id)}>Not renewing</button><button className="btn primary" onClick={() => setRenew(a)}>Renew</button></div></div>); })}</div>}</Panel>
      {leaving.map((c) => {
        const list = steps.data!.filter((s) => s.client_id === c.id), open = invoices.filter((i) => i.client_id === c.id && i.due > 0), owed = open.reduce((s, i) => s + i.due, 0), drafts = invoices.filter((i) => i.client_id === c.id && i.status === 'draft').length;
        const ready = !owed && !drafts && list.every((s) => s.done_on);
        return (
          <Panel key={c.id} title={`Closing ${c.name}`} actions={owed ? <Link to="/payments"><Tag tone="bad">{exact(owed)} still to pay</Tag></Link> : drafts ? <Link to="/invoices"><Tag tone="warn">{plural(drafts, 'draft invoice')}</Tag></Link> : <Tag tone="good">Nothing left to pay</Tag>}>
            <Ticks items={list} />
            <div className="pad" style={{ paddingTop: 0 }}><button className="btn primary" disabled={!ready} onClick={() => { if (sure(`Mark ${c.name} as ended?`)) void attempt(async () => {
              for (const a of agreements.data!.filter((x) => x.client_id === c.id && x.status === 'signed')) await store.update('agreements', { id: a.id }, { status: 'ended' });
              await store.update('clients', { id: c.id }, { status: 'ended' }); refresh('clients', 'agreements');
            }, `${c.name} is closed`); }}>Close the project</button>{!ready && <span className="muted small"> Opens when every step is ticked and nothing is left to pay.</span>}</div>
          </Panel>
        );
      })}
      {renew && <Modal title={`Renew ${nameOf(renew.client_id)}`} onClose={() => setRenew(null)}>
        <Form submit="Draft the new agreement" onSubmit={async (d) => {
          const start = addDays(renew.end_date!, 1), end = termEnd(start, Number(d.months));
          // Same text, with only the dates in it moved on.
          const body = renew.body.replaceAll(longDate(renew.start_date), '\u0000').replaceAll(longDate(renew.end_date!), longDate(end)).replaceAll('\u0000', longDate(start));
          const made = await store.insert('agreements', { client_id: renew.client_id, proposal_id: null, title: renew.title, body, start_date: start, end_date: end, status: 'draft', signed_by: '', signed_on: null }) as Agreement;
          refresh('agreements'); go(`/agreements/${made.id}`);
        }}><p>It keeps the same text and starts the day after this one ends. Check the fee before you send it.</p><Field label="For how long?"><select name="months" defaultValue={6}><option value={3}>3 months</option><option value={6}>6 months</option><option value={12}>12 months</option></select></Field></Form>
      </Modal>}
      {closing && <Modal title="Close a project" onClose={() => setClosing(false)}><Form submit="Start the closing checklist" onSubmit={async (d) => { await startClosing(d.client_id); setClosing(false); }}>
        <Field label="Client"><select name="client_id" required defaultValue=""><option value="" disabled>Choose a client</option>{clients.data.filter((c) => c.status !== 'ended' && !leaving.includes(c)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </Form></Modal>}
    </>
  );
}
