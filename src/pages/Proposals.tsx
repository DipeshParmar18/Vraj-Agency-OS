import { ArrowLeft, ArrowRight, FileText, Plus, Printer, Send, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { SERVICES } from '../../shared/agents.js';
import { addDays, longDate, monthStart, proposalTotals, PROPOSAL_TERMS, scopeFor, type Item, type Proposal as Row } from '../../shared/deals.js';
import { isHealth } from '../../shared/sales.js';
import { acceptProposal, useBusiness } from '../lib/deals.js';
import { exact, today, when } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client, Lead } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag, toast, type Tone } from '../ui/bits.js';
import { ItemsEditor, readWho, SendModal, WhoField } from '../ui/deals.js';

const LABEL: Record<Row['status'], [string, Tone]> = { draft: ['Draft', ''], sent: ['Sent, waiting', 'info'], accepted: ['Accepted', 'good'], declined: ['Declined', 'bad'] };
const price = (items: Item[]) => { const t = proposalTotals(items); return [t.monthly && `${exact(t.monthly)} a month`, t.once && `${exact(t.once)} one time`].filter(Boolean).join(' and ') || 'No price yet'; };
const useBoth = () => ({ leads: useTable<Lead>('leads', { order: 'created_at' }), clients: useTable<Client>('clients', { order: 'name', ascending: true }) });
const ServiceChecks = ({ picked = [] }: { picked?: string[] }) => <fieldset className="checks"><legend>Services</legend>{SERVICES.map((s) => <label className="check" key={s.id}><input type="checkbox" name="services" value={s.id} defaultChecked={picked.includes(s.id)} />{s.service}</label>)}</fieldset>;

export function Proposals() {
  const go = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, error } = useTable<Row>('proposals', { order: 'created_at' });
  const { leads, clients } = useBoth();
  const [adding, setAdding] = useState(false);
  const lead = params.get('lead');
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data || !leads.data || !clients.data) return <Loading />;
  const from = leads.data.find((l) => l.id === lead);
  return (
    <>
      <Head title="Proposals" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />New proposal</button>}>What you will do, what it costs and until when the offer stands.</Head>
      <Panel title="All proposals" icon={FileText}>{!data.length ? <Empty title="No proposals yet.">Write one after you have talked with a lead.</Empty> : (
        <div className="list">{data.map((p) => <Link key={p.id} to={`/proposals/${p.id}`}><div className="grow"><b>{p.to_name}</b><span className="muted small">{p.title}, {price(p.items)}, {when(p.created_at)}</span></div>
          {p.status === 'sent' && p.valid_until && p.valid_until < today() ? <Tag tone="warn">Offer has ended</Tag> : <Tag tone={LABEL[p.status][1]}>{LABEL[p.status][0]}</Tag>}<ArrowRight size={16} aria-hidden /></Link>)}</div>
      )}</Panel>
      {(adding || lead) && <Modal title="New proposal" onClose={() => { setAdding(false); setParams({}, { replace: true }); }}>
        <Form submit="Create draft" onSubmit={async ({ who }, f) => {
          const ids = readWho(who), l = leads.data!.find((x) => x.id === ids.lead_id), c = clients.data!.find((x) => x.id === ids.client_id);
          const services = f.getAll('services') as string[];
          if (!services.length) throw new Error('Pick at least one service.');
          const made = await store.insert('proposals', {
            ...ids, to_name: l ? l.company || l.name : c!.name, title: 'Digital marketing proposal', goal: '', scope: scopeFor(services), timeline: 'Week 1: setup and access.\nWeek 2: first work goes live.\nEvery month: improvements and a report.',
            terms: PROPOSAL_TERMS, valid_until: addDays(today(), 15), status: 'draft', sent_on: null,
            items: services.map((s) => ({ text: SERVICES.find((x) => x.id === s)!.service, qty: 1, price: 0, monthly: s !== 'web' })),
          }) as Row;
          refresh('proposals'); go(`/proposals/${made.id}`);
        }}>
          <WhoField leads={leads.data} clients={clients.data} start={from && `lead:${from.id}`} />
          <ServiceChecks picked={SERVICES.filter((s) => from?.interest.toLowerCase().includes(s.service.toLowerCase().split(' ')[0])).map((s) => s.id)} />
        </Form>
      </Modal>}
    </>
  );
}

export function Proposal() {
  const { id = '' } = useParams();
  const { data, error } = useTable<Row>('proposals', { eq: { id } });
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  if (!data[0]) return <Empty title="This proposal was not found."><Link className="btn" to="/proposals">All proposals</Link></Empty>;
  return <Editor key={id} p={data[0]} />;
}

function Editor({ p }: { p: Row }) {
  const go = useNavigate();
  const { leads, clients } = useBoth();
  const { business } = useBusiness();
  const [items, setItems] = useState(p.items);
  const [open, setOpen] = useState<'send' | 'yes' | null>(null);
  const lead = leads.data?.find((l) => l.id === p.lead_id), client = clients.data?.find((c) => c.id === p.client_id);
  const locked = p.status === 'accepted', unpriced = p.items.some((i) => !Number(i.price)) || !p.items.length;
  const unsaved = JSON.stringify(items) !== JSON.stringify(p.items);
  const move = (patch: Partial<Row>, text: string) => attempt(async () => { await store.update('proposals', { id: p.id }, patch); refresh('proposals'); }, text);
  return (
    <>
      <Link to="/proposals" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All proposals</Link>
      <Head title={p.to_name} actions={<>
        <Link className="btn" to={`/print/proposal/${p.id}`} target="_blank"><Printer size={16} aria-hidden />Open as PDF</Link>
        {!locked && <button className="btn" disabled={unpriced || unsaved} onClick={() => setOpen('send')}><Send size={16} aria-hidden />Send</button>}
        {!locked && <button className="btn primary" disabled={unpriced || unsaved || !leads.data || !clients.data} onClick={() => setOpen('yes')}><ThumbsUp size={16} aria-hidden />They said yes</button>}
      </>}>{p.title}, {price(p.items)}</Head>
      <div className="row"><Tag tone={LABEL[p.status][1]}>{LABEL[p.status][0]}</Tag>{p.sent_on && <span className="muted small">Sent on {longDate(p.sent_on)}</span>}
        {locked && client && <span className="small">Next: <Link to="/agreements">get the agreement signed</Link> and <Link to="/invoices">issue the first invoice</Link>.</span>}</div>
      {!locked && (unsaved ? <Notice tone="warn">Save the proposal before you send it.</Notice> : unpriced && <Notice tone="warn">Add a price to every line and save. Then you can send it.</Notice>)}
      {lead && isHealth(lead) && <Notice tone="warn">This looks like a health business. Offer a fixed fee, never a price per lead or patient.</Notice>}
      <Panel title="The proposal"><div className="pad">
        <Form submit="Save proposal" off={locked} onSubmit={async (d) => { await store.update('proposals', { id: p.id }, { ...d, valid_until: d.valid_until || null, items }); refresh('proposals'); toast('Proposal saved'); }}
          extra={!locked && <>
            {p.status === 'sent' && <button type="button" className="btn plain" onClick={() => move({ status: 'declined' }, 'Marked as declined')}>They said no</button>}
            <button type="button" className="btn plain danger" onClick={() => { if (sure('Delete this proposal?')) void attempt(async () => { await store.remove('proposals', p.id); refresh('proposals'); go('/proposals'); }, 'Proposal deleted'); }}>Delete</button></>}>
          <fieldset disabled={locked} className="form" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className="two">
              <Field label="For"><input name="to_name" required maxLength={200} defaultValue={p.to_name} /></Field>
              <Field label="Title"><input name="title" required maxLength={200} defaultValue={p.title} /></Field>
              <Field label="Offer stands until"><input name="valid_until" type="date" defaultValue={p.valid_until ?? ''} /></Field>
            </div>
            <Field label="What they want" hint="Their goal in their own words, from your meeting notes."><textarea name="goal" rows={3} maxLength={4000} defaultValue={p.goal} /></Field>
            <Field label="What we will do" hint="One point on each line."><textarea name="scope" rows={7} maxLength={8000} defaultValue={p.scope} /></Field>
            <Field label="When"><textarea name="timeline" rows={3} maxLength={4000} defaultValue={p.timeline} /></Field>
            <div className="field"><span>Price</span><ItemsEditor items={items} onChange={setItems} monthly /><small>{price(items)}{business.business_gstin && Number(business.tax_percent) > 0 && `, plus ${Number(business.tax_percent)}% GST`}</small></div>
            <Field label="Terms"><textarea name="terms" rows={5} maxLength={8000} defaultValue={p.terms} /></Field>
          </fieldset>
        </Form>
      </div></Panel>
      {open === 'send' && <SendModal title="Send the proposal" attachment={`/print/proposal/${p.id}`} email={lead?.email || client?.email} phone={lead?.phone || client?.phone} onClose={() => setOpen(null)}
        start={{ subject: `${p.title} for ${p.to_name}`, body: `Hello,\n\nThank you for your time. Here is our proposal for ${p.to_name}.\n\nPrice: ${price(p.items)}.${p.valid_until ? `\nThe offer stands until ${longDate(p.valid_until)}.` : ''}\n\nIs there anything you would like to change before we start?\n\nThank you,\n${business.business_name}` }}
        onSent={async () => {
          await store.update('proposals', { id: p.id }, { status: 'sent', sent_on: today() });
          if (lead && ['new', 'contacted'].includes(lead.stage)) await store.update('leads', { id: lead.id }, { stage: 'proposal', value: proposalTotals(p.items).monthly || proposalTotals(p.items).once });
          await store.insert('tasks', { title: `Ask ${p.to_name} about the proposal`.slice(0, 300), details: '', client_id: p.client_id, agent_id: 'sales', priority: 'medium', due_date: addDays(today(), 3) });
          refresh('proposals', 'leads', 'tasks');
        }}><p className="muted small">After you press I sent it, a follow-up is set for 3 days from now.</p></SendModal>}
      {open === 'yes' && <Modal title={`${p.to_name} said yes`} onClose={() => setOpen(null)}>
        <Form submit="Start the project" onSubmit={async (d, f) => {
          const services = f.getAll('services') as string[];
          const c = await acceptProposal(p, lead, business, { start: d.start, months: Number(d.months), monthly: Number(d.monthly) || 0, services });
          toast(`${c.name} is ready. Next, get the agreement signed.`); go('/agreements');
        }}>
          <p>This {client ? 'updates the client' : 'adds the client with starter tasks'}, and prepares the agreement and the first invoice as drafts for you to check.</p>
          <div className="two">
            <Field label="Start date"><input name="start" type="date" required defaultValue={monthStart(today()) === today() ? today() : addDays(today(), 7)} /></Field>
            <Field label="Agreement length"><select name="months" defaultValue={proposalTotals(p.items).monthly ? 6 : 0}><option value={3}>3 months</option><option value={6}>6 months</option><option value={12}>12 months</option><option value={0}>Until the work is done</option></select></Field>
            <Field label="Monthly value of this client"><input name="monthly" type="number" min={0} step="0.01" defaultValue={proposalTotals(p.items).monthly || Number(client?.monthly_value ?? 0)} /></Field>
          </div>
          <ServiceChecks picked={[...client?.services ?? [], ...SERVICES.filter((s) => p.items.some((i) => i.text.includes(s.service))).map((s) => s.id)]} />
        </Form>
      </Modal>}
    </>
  );
}
