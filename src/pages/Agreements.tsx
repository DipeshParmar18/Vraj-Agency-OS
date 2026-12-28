import { ArrowLeft, ArrowRight, FileSignature, PenLine, Plus, Printer, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { agreementText, longDate, scopeFor, termEnd, type Agreement as Row } from '../../shared/deals.js';
import { useBusiness } from '../lib/deals.js';
import { exact, today } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag, toast, type Tone } from '../ui/bits.js';
import { SendModal } from '../ui/deals.js';

const LABEL: Record<Row['status'], [string, Tone]> = { draft: ['Draft', ''], sent: ['Sent, not signed', 'warn'], signed: ['Signed', 'good'], ended: ['Ended', ''] };
const useClientList = () => useTable<Client>('clients', { order: 'name', ascending: true });

export function Agreements() {
  const go = useNavigate();
  const { data, error } = useTable<Row>('agreements', { order: 'created_at' });
  const clients = useClientList();
  const { business } = useBusiness();
  const [adding, setAdding] = useState(false);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !clients.data) return <Loading />;
  return (
    <>
      <Head title="Agreements" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />New agreement</button>}>Written down and signed before the work starts.</Head>
      <Panel title="All agreements" icon={FileSignature}>{!data.length ? <Empty title="No agreements yet.">One is drafted for you when a client accepts a proposal.</Empty> : (
        <div className="list">{data.map((a) => <Link key={a.id} to={`/agreements/${a.id}`}><div className="grow"><b>{clients.data!.find((c) => c.id === a.client_id)?.name}</b><span className="muted small">{a.title}, from {longDate(a.start_date)}{a.end_date ? ` to ${longDate(a.end_date)}` : ''}</span></div><Tag tone={LABEL[a.status][1]}>{LABEL[a.status][0]}</Tag><ArrowRight size={16} aria-hidden /></Link>)}</div>
      )}</Panel>
      {adding && <Modal title="New agreement" onClose={() => setAdding(false)}>
        <Form submit="Create draft" onSubmit={async (d) => {
          const c = clients.data!.find((x) => x.id === d.client_id)!, end = Number(d.months) ? termEnd(d.start, Number(d.months)) : null;
          const made = await store.insert('agreements', { client_id: c.id, proposal_id: null, title: 'Digital marketing agreement', start_date: d.start, end_date: end, status: 'draft', signed_by: '', signed_on: null,
            body: agreementText({ agency: business.business_name, client: c.name, scope: scopeFor(c.services), monthly: Number(c.monthly_value) ? exact(Number(c.monthly_value)) : '', once: '', start: d.start, end, paymentDays: Number(business.payment_days) }) }) as Row;
          refresh('agreements'); go(`/agreements/${made.id}`);
        }}>
          <Field label="Client"><select name="client_id" required defaultValue=""><option value="" disabled>Choose a client</option>{clients.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <div className="two">
            <Field label="Start date"><input name="start" type="date" required defaultValue={today()} /></Field>
            <Field label="Length"><select name="months" defaultValue={6}><option value={3}>3 months</option><option value={6}>6 months</option><option value={12}>12 months</option><option value={0}>Until the work is done</option></select></Field>
          </div>
        </Form>
      </Modal>}
    </>
  );
}

export function Agreement() {
  const { id = '' } = useParams();
  const go = useNavigate();
  const { data, error } = useTable<Row>('agreements', { eq: { id } });
  const clients = useClientList();
  const { business } = useBusiness();
  const [open, setOpen] = useState<'send' | 'sign' | null>(null);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !clients.data) return <Loading />;
  const a = data[0], c = clients.data.find((x) => x.id === a?.client_id);
  if (!a || !c) return <Empty title="This agreement was not found."><Link className="btn" to="/agreements">All agreements</Link></Empty>;
  const locked = a.status === 'signed' || a.status === 'ended';
  const save = async (patch: Partial<Row>) => { await store.update('agreements', { id: a.id }, patch); refresh('agreements'); };
  return (
    <>
      <Link to="/agreements" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All agreements</Link>
      <Head title={c.name} actions={<>
        <Link className="btn" to={`/print/agreement/${a.id}`} target="_blank"><Printer size={16} aria-hidden />Open as PDF</Link>
        {!locked && <button className="btn" onClick={() => setOpen('send')}><Send size={16} aria-hidden />Send</button>}
        {!locked && <button className="btn primary" onClick={() => setOpen('sign')}><PenLine size={16} aria-hidden />It is signed</button>}
      </>}>{a.title}</Head>
      <div className="row"><Tag tone={LABEL[a.status][1]}>{LABEL[a.status][0]}</Tag>{a.signed_on && <span className="muted small">Signed by {a.signed_by} on {longDate(a.signed_on)}. <Link to="/onboarding">Go to onboarding</Link></span>}</div>
      {!locked && <Notice tone="warn">This is a plain starting text, not legal advice. Have a lawyer check it once before you rely on it.</Notice>}
      <Panel title="The agreement"><div className="pad">
        <Form key={a.status} submit="Save agreement" off={locked} onSubmit={async (d) => {
          if (d.end_date && d.end_date < d.start_date) throw new Error('The end date is before the start date.');
          await save({ ...d, end_date: d.end_date || null }); toast('Agreement saved');
        }} extra={!locked && <button type="button" className="btn plain danger" onClick={() => { if (sure('Delete this agreement?')) void attempt(async () => { await store.remove('agreements', a.id); refresh('agreements'); go('/agreements'); }, 'Agreement deleted'); }}>Delete</button>}>
          <fieldset disabled={locked} className="form" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <Field label="Title"><input name="title" required maxLength={200} defaultValue={a.title} /></Field>
            <div className="two">
              <Field label="Starts"><input name="start_date" type="date" required defaultValue={a.start_date} /></Field>
              <Field label="Ends" hint="If you change a date, change it in part 3 of the text too."><input name="end_date" type="date" defaultValue={a.end_date ?? ''} /></Field>
            </div>
            <Field label="Text"><textarea name="body" rows={24} maxLength={30000} defaultValue={a.body} /></Field>
          </fieldset>
        </Form>
      </div></Panel>
      {open === 'send' && <SendModal title="Send the agreement" attachment={`/print/agreement/${a.id}`} email={c.email} phone={c.phone} onClose={() => setOpen(null)} onSent={() => save({ status: 'sent' })}
        start={{ subject: `Agreement for ${c.name}`, body: `Hello${c.contact_name ? ` ${c.contact_name}` : ''},\n\nHere is the agreement we discussed. Please read it, sign it and send me a photo or scan.\n\nTell me if you want anything changed first.\n\nThank you,\n${business.business_name}` }} />}
      {open === 'sign' && <Modal title="It is signed" onClose={() => setOpen(null)}>
        <Form submit="Save as signed" onSubmit={async (d) => { await save({ status: 'signed', signed_by: d.signed_by, signed_on: d.signed_on }); toast('Saved as signed'); setOpen(null); }}>
          <p>After this the text is locked. Keep the signed copy in your Google Drive.</p>
          <div className="two"><Field label="Signed by"><input name="signed_by" required maxLength={200} defaultValue={c.contact_name} /></Field><Field label="Signed on"><input name="signed_on" type="date" required max={today()} defaultValue={today()} /></Field></div>
        </Form>
      </Modal>}
    </>
  );
}
