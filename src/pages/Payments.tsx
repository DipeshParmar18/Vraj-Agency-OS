import { IndianRupee, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { longDate, METHODS, monthName, monthStart, reminder } from '../../shared/deals.js';
import { useInvoices, type OpenInvoice } from '../lib/deals.js';
import { exact, money, plural, today } from '../lib/format.js';
import { refresh, store } from '../lib/store.js';
import { Empty, Field, Form, Head, Loading, Modal, Notice, Panel, Stat, Tag, toast } from '../ui/bits.js';
import { SendModal } from '../ui/deals.js';

export function PaymentForm({ i, onClose }: { i: OpenInvoice; onClose: () => void }) {
  return (
    <Modal title={`Payment for ${i.number}`} onClose={onClose}>
      <Form submit="Save payment" onSubmit={async (d) => {
        if (Number(d.amount) > i.due) throw new Error(`That is more than the ${exact(i.due, i.bill_from.currency)} still to pay.`);
        await store.insert('payments', { invoice_id: i.id, amount: Number(d.amount), paid_on: d.paid_on, method: d.method, reference: d.reference });
        refresh('payments'); toast(Number(d.amount) === i.due ? 'Paid in full' : 'Payment saved'); onClose();
      }}>
        <div className="two">
          <Field label="Amount" hint={`${exact(i.due, i.bill_from.currency)} is still to pay.`}><input name="amount" type="number" min={0.01} step="0.01" required defaultValue={i.due} /></Field>
          <Field label="Received on"><input name="paid_on" type="date" required max={today()} defaultValue={today()} /></Field>
          <Field label="How"><select name="method">{METHODS.map(([m, label]) => <option key={m} value={m}>{label}</option>)}</select></Field>
          <Field label="Reference"><input name="reference" maxLength={200} placeholder="UTR or UPI reference" /></Field>
        </div>
        <p className="muted small">Check that the money is in your account first. If the client held back TDS, save that part as a second payment, so the invoice can be closed.</p>
      </Form>
    </Modal>
  );
}

export const RemindModal = ({ i, onClose }: { i: OpenInvoice; onClose: () => void }) => (
  <SendModal title={`Remind ${i.bill_to.name}`} start={reminder(i, exact(i.due, i.bill_from.currency), i.daysLate)} email={i.bill_to.email} phone={i.bill_to.phone} attachment={`/print/invoice/${i.id}`} onClose={onClose}
    onSent={async () => { await store.update('invoices', { id: i.id }, { last_reminded_on: today() }); refresh('invoices'); }} />
);

export function Payments() {
  const { data, payments, error } = useInvoices();
  const [pay, setPay] = useState<OpenInvoice | null>(null), [remind, setRemind] = useState<OpenInvoice | null>(null);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !payments) return <Loading />;
  const open = data.filter((i) => i.due > 0).sort((a, b) => a.due_date.localeCompare(b.due_date)), late = open.filter((i) => i.daysLate);
  const sum = (list: { due: number }[]) => list.reduce((s, i) => s + i.due, 0), month = monthStart(today());
  // Tax the client held back never reaches the bank, so it is not money received.
  const received = payments.filter((p) => p.paid_on >= month && p.method !== 'tds').reduce((s, p) => s + Number(p.amount), 0);
  return (
    <>
      <Head title="Payments">Who still has to pay, and what came in.</Head>
      <div className="tiles">
        <Stat label="Still to come" value={money(sum(open))} note={plural(open.length, 'invoice')} />
        <Stat label="Overdue" value={money(sum(late))} tone={late.length ? 'bad' : ''} note={plural(late.length, 'invoice')} />
        <Stat label={`Received in ${monthName(month)}`} value={money(received)} />
        <Stat label="Drafts not issued" value={data.filter((i) => i.status === 'draft').length} to="/invoices" />
      </div>
      <Panel title="Waiting for payment" icon={Wallet}>{!open.length ? <Empty title="Everything is paid.">Issued invoices appear here until the last rupee is in.</Empty> : (
        <div className="list">{open.map((i) => <div key={i.id} style={{ flexWrap: 'wrap' }}><div className="grow" style={{ minWidth: 190 }}><b><Link className="quiet" to={`/invoices/${i.id}`}>{i.bill_to.name}</Link></b><span className="muted small">{i.number}, due {longDate(i.due_date)}{i.last_reminded_on && `, reminded on ${longDate(i.last_reminded_on)}`}</span></div>
          {i.daysLate > 0 && <Tag tone="bad">{plural(i.daysLate, 'day')} late</Tag>}<b className="num">{exact(i.due, i.bill_from.currency)}</b>
          <div className="row"><button className="btn" onClick={() => setRemind(i)}>Remind</button><button className="btn primary" onClick={() => setPay(i)}>Record a payment</button></div></div>)}</div>
      )}</Panel>
      <Panel title="Received" icon={IndianRupee}>{!payments.length ? <Empty title="No payments yet." /> : (
        <div className="list">{payments.slice(0, 50).map((p) => { const i = data.find((x) => x.id === p.invoice_id); return <Link key={p.id} to={`/invoices/${p.invoice_id}`}><div className="grow"><b>{i?.bill_to.name}</b><span className="muted small">{i?.number}, {METHODS.find(([m]) => m === p.method)?.[1]}, {longDate(p.paid_on)}</span></div><b className="num">{exact(Number(p.amount), i?.bill_from.currency)}</b></Link>; })}</div>
      )}</Panel>
      {pay && <PaymentForm i={pay} onClose={() => setPay(null)} />}
      {remind && <RemindModal i={remind} onClose={() => setRemind(null)} />}
    </>
  );
}
