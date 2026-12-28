import { ArrowLeft, ArrowRight, Building2, ContactRound, Plus, Printer, Receipt, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { invoiceTotals, longDate, METHODS, monthName, monthStart, type Invoice as Row, type InvoiceState } from '../../shared/deals.js';
import { draftInvoice, retainerItem, toBill, useBusiness, useInvoices, withParties, type OpenInvoice } from '../lib/deals.js';
import { exact, plural, today } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client, Settings } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag, toast, type Tone } from '../ui/bits.js';
import { BusinessForm, ContactForm, ItemsEditor, SendModal } from '../ui/deals.js';
import { PaymentForm, RemindModal } from './Payments.js';

const LABEL: Record<InvoiceState, [string, Tone]> = { draft: ['Draft', ''], cancelled: ['Cancelled', ''], paid: ['Paid', 'good'], overdue: ['Overdue', 'bad'], part: ['Part paid', 'warn'], unpaid: ['Not paid yet', 'info'] };
export const InvoiceTag = ({ state }: { state: InvoiceState }) => <Tag tone={LABEL[state][1]}>{LABEL[state][0]}</Tag>;
const useClientList = () => useTable<Client>('clients', { order: 'name', ascending: true });

export function Invoices() {
  const go = useNavigate();
  const { data, error } = useInvoices();
  const clients = useClientList(), settings = useTable<Settings>('settings');
  const { business, ready } = useBusiness();
  const [open, setOpen] = useState<'new' | 'business' | null>(null);
  const [busy, setBusy] = useState(false);
  if (error || clients.error) return <Notice tone="bad">{error || clients.error}</Notice>;
  if (!data || !clients.data || !ready) return <Loading />;
  const month = monthStart(today()), due = toBill(clients.data, data, month);
  const billAll = async () => { setBusy(true); await attempt(async () => { for (const c of due) await draftInvoice(c, business, [retainerItem(c, month)], { for_month: month }); }, 'Drafts are ready. Check each one, then issue it.'); setBusy(false); };
  return (
    <>
      <Head title="Invoices" actions={<><button className="btn" onClick={() => setOpen('business')}><Building2 size={16} aria-hidden />Your business details</button><button className="btn primary" onClick={() => setOpen('new')}><Plus size={17} aria-hidden />New invoice</button></>}>Check a draft, issue it, then send it.</Head>
      {!business.upi_id && !business.bank_details && <Notice tone="warn"><div className="row between">Add your UPI ID or bank details, so clients know how to pay you.<button className="btn" onClick={() => setOpen('business')}>Add details</button></div></Notice>}
      {due.length > 0 && <Notice><div className="row between"><span>{plural(due.length, 'monthly client')} without an invoice for {monthName(month)}: {due.map((c) => c.name).join(', ')}.</span><button className="btn" disabled={busy} onClick={billAll}>{busy ? 'Working' : 'Make drafts'}</button></div></Notice>}
      <Panel title="All invoices" icon={Receipt}>{!data.length ? <Empty title="No invoices yet." /> : (
        <div className="list">{data.map((i) => <Link key={i.id} to={`/invoices/${i.id}`}><div className="grow"><b>{i.bill_to.name || clients.data!.find((c) => c.id === i.client_id)?.name || 'No client'}</b><span className="muted small">{i.number || 'No number yet'}, due {longDate(i.due_date)}</span></div><b className="num">{exact(i.total, i.bill_from.currency)}</b><InvoiceTag state={i.state} /><ArrowRight size={16} aria-hidden /></Link>)}</div>
      )}</Panel>
      {open === 'business' && <BusinessForm settings={settings.data?.[0]} onClose={() => setOpen(null)} />}
      {open === 'new' && <Modal title="New invoice" onClose={() => setOpen(null)}>
        <Form submit="Create draft" onSubmit={async (d) => {
          const c = clients.data!.find((x) => x.id === d.client_id)!, monthly = due.includes(c);
          go(`/invoices/${(await draftInvoice(c, business, monthly ? [retainerItem(c, month)] : [{ text: '', qty: 1, price: 0 }], { for_month: monthly ? month : null })).id}`);
        }}><Field label="Client"><select name="client_id" required defaultValue=""><option value="" disabled>Choose a client</option>{clients.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></Form>
      </Modal>}
    </>
  );
}

export function Invoice() {
  const { id = '' } = useParams();
  const { data, error } = useInvoices();
  const clients = useClientList();
  if (error || clients.error) return <Notice tone="bad">{error || clients.error}</Notice>;
  if (!data || !clients.data) return <Loading />;
  const i = data.find((x) => x.id === id);
  if (!i) return <Empty title="This invoice was not found."><Link className="btn" to="/invoices">All invoices</Link></Empty>;
  const c = clients.data.find((x) => x.id === i.client_id);
  return (
    <>
      <Link to="/invoices" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All invoices</Link>
      {i.status === 'draft' ? <Draft key={i.id} i={i} c={c} /> : <Issued i={i} />}
    </>
  );
}

const Sums = ({ inv }: { inv: Row }) => {
  const t = invoiceTotals(inv), cur = inv.bill_from.currency;
  return <div className="sums num"><span>Amount</span><span>{exact(t.subtotal, cur)}</span>{t.taxes.map(([label, n]) => [<span key={label}>{label}</span>, <span key={`${label}n`}>{exact(n, cur)}</span>])}<span className="all">Total</span><span className="all">{exact(t.total, cur)}</span></div>;
};

function Draft({ i, c }: { i: OpenInvoice; c?: Client }) {
  const go = useNavigate();
  const { business: b } = useBusiness();
  const settings = useTable<Settings>('settings');
  const [items, setItems] = useState(i.items), [tax, setTax] = useState(Number(i.tax_percent));
  const [contact, setContact] = useState(false);
  const live = withParties({ ...i, items, tax_percent: tax }, b, settings.data?.[0]?.currency ?? 'INR', c);
  const save = async (d: Record<string, string>, issue: boolean) => {
    if (d.due_date < d.issue_date) throw new Error('The due date is before the invoice date.');
    if (issue && !(invoiceTotals(live).total > 0)) throw new Error('The total is zero. Add a price first.');
    if (issue && !sure('Issue this invoice? It gets a number and cannot be changed after that, only cancelled.')) return;
    await store.update('invoices', { id: i.id }, { issue_date: d.issue_date, due_date: d.due_date, notes: d.notes, items, tax_percent: tax });
    if (issue) await store.update('invoices', { id: i.id }, { status: 'issued' });
    refresh('invoices'); toast(issue ? 'Invoice issued. Now send it.' : 'Draft saved');
  };
  return (
    <>
      <Head title={c?.name ?? 'No client'} actions={<>{c && <button className="btn" onClick={() => setContact(true)}><ContactRound size={16} aria-hidden />Contact and billing</button>}<Link className="btn" to={`/print/invoice/${i.id}`} target="_blank"><Printer size={16} aria-hidden />Preview</Link></>}>Draft invoice{i.for_month && ` for ${monthName(i.for_month)}`}</Head>
      {c && !c.address && <Notice tone="warn">No billing address is saved for this client. Add it before you issue the invoice.</Notice>}
      {tax > 0 && c && (!c.state || !b.business_state) && <Notice tone="warn">Add the state for {!b.business_state ? 'your business' : c.name}. Without both states the app charges IGST.</Notice>}
      <Panel title="Invoice"><div className="pad">
        <Form submit="Save draft" onSubmit={(d) => save(d, false)} extra={<>
          <button type="button" className="btn" onClick={(e) => { const f = e.currentTarget.form!; if (f.reportValidity()) void attempt(() => save(Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v)])), true)); }}>Issue invoice</button>
          <button type="button" className="btn plain danger" onClick={() => { if (sure('Delete this draft?')) void attempt(async () => { await store.remove('invoices', i.id); refresh('invoices'); go('/invoices'); }, 'Draft deleted'); }}>Delete</button></>}>
          <div className="two">
            <Field label="Invoice date"><input name="issue_date" type="date" required defaultValue={i.issue_date} /></Field>
            <Field label="Pay by"><input name="due_date" type="date" required defaultValue={i.due_date} /></Field>
            {b.business_gstin && <Field label="GST %"><input type="number" min={0} max={100} step="0.01" value={tax} onChange={(e) => setTax(Number(e.target.value))} /></Field>}
          </div>
          <div className="field"><span>Lines</span><ItemsEditor items={items} onChange={setItems} /></div>
          <Sums inv={live} />
          <Field label="Note on the invoice"><textarea name="notes" rows={2} maxLength={1000} defaultValue={i.notes} /></Field>
        </Form>
      </div></Panel>
      {contact && c && <ContactForm client={c} onClose={() => setContact(false)} />}
    </>
  );
}

function Issued({ i }: { i: OpenInvoice }) {
  const { payments } = useInvoices();
  const [open, setOpen] = useState<'send' | 'pay' | 'remind' | null>(null);
  const cur = i.bill_from.currency, got = payments?.filter((p) => p.invoice_id === i.id) ?? [];
  const cancel = () => { if (sure(`Cancel invoice ${i.number}? The number stays used. This cannot be undone.`)) void attempt(async () => { await store.update('invoices', { id: i.id }, { status: 'cancelled' }); refresh('invoices'); }, 'Invoice cancelled'); };
  return (
    <>
      <Head title={`${i.bill_to.name}, ${i.number}`} actions={<>
        <Link className="btn" to={`/print/invoice/${i.id}`} target="_blank"><Printer size={16} aria-hidden />Open as PDF</Link>
        {i.status === 'issued' && <button className="btn" onClick={() => setOpen('send')}><Send size={16} aria-hidden />Send</button>}
        {i.due > 0 && <button className="btn" onClick={() => setOpen('remind')}>Remind</button>}
        {i.due > 0 && <button className="btn primary" onClick={() => setOpen('pay')}>Record a payment</button>}
      </>}>{i.due > 0 ? `${exact(i.due, cur)} still to pay by ${longDate(i.due_date)}` : i.state === 'paid' ? 'Paid in full' : 'Cancelled'}</Head>
      <div className="row"><InvoiceTag state={i.state} />{i.last_reminded_on && <span className="muted small">Last reminder on {longDate(i.last_reminded_on)}</span>}</div>
      <Panel title="Lines"><div className="pad stack">{i.items.map((x, n) => <div key={n} className="row between"><span>{x.text}{x.qty !== 1 && ` (${x.qty} × ${exact(x.price, cur)})`}</span><span className="num">{exact(x.qty * x.price, cur)}</span></div>)}<Sums inv={i} /></div></Panel>
      <Panel title="Payments">{!got.length ? <Empty title="No payment yet." /> : <div className="list">{got.map((p) => <div key={p.id}><div className="grow"><b className="num">{exact(Number(p.amount), cur)}</b><span className="muted small">{METHODS.find(([m]) => m === p.method)?.[1]}, {longDate(p.paid_on)}{p.reference && `, ${p.reference}`}</span></div>
        <button className="btn plain" onClick={() => { if (sure('Remove this payment?')) void attempt(async () => { await store.remove('payments', p.id); refresh('payments'); }, 'Payment removed'); }}>Remove</button></div>)}</div>}</Panel>
      {i.status === 'issued' && !got.length && <button className="btn plain danger" style={{ justifySelf: 'start' }} onClick={cancel}>Cancel this invoice</button>}
      {open === 'send' && <SendModal title="Send the invoice" attachment={`/print/invoice/${i.id}`} email={i.bill_to.email} phone={i.bill_to.phone} onClose={() => setOpen(null)}
        start={{ subject: `Invoice ${i.number}`, body: `Hello${i.bill_to.contact ? ` ${i.bill_to.contact}` : ''},\n\nHere is invoice ${i.number} for ${exact(i.total, cur)}. Please pay by ${longDate(i.due_date)}.${i.bill_from.upi ? `\n\nYou can scan the QR code on the invoice, or pay by UPI to ${i.bill_from.upi}.` : ''}\n\nThank you,\n${i.bill_from.name}` }} />}
      {open === 'pay' && <PaymentForm i={i} onClose={() => setOpen(null)} />}
      {open === 'remind' && <RemindModal i={i} onClose={() => setOpen(null)} />}
    </>
  );
}
