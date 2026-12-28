import { CalendarDays, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Meeting } from '../../shared/deals.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client, Lead } from '../lib/types.js';
import { Empty, Field, Form, Head, Loading, Modal, Notice, Panel, sure, Tag, toast } from '../ui/bits.js';
import { readWho, WhoField } from '../ui/deals.js';

const at = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** The time in the owner's own time zone, as the date field wants it. */
const local = (d: Date) => `${d.toLocaleDateString('en-CA')}T${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
const tomorrow = () => { const d = new Date(Date.now() + 86_400_000); d.setHours(11, 0, 0, 0); return local(d); };

const QUESTIONS = `What do they sell, and to whom?
Where do enquiries come from today?
What have they tried, and what did it cost?
How many new customers a month would make this worth it?
What can they spend each month, on ads and on our fee?
Who decides, and by when?`;

export function Meetings() {
  const [params, setParams] = useSearchParams();
  const meetings = useTable<Meeting>('meetings', { order: 'starts_at', ascending: true });
  const leads = useTable<Lead>('leads', { order: 'created_at' }), clients = useTable<Client>('clients', { order: 'name', ascending: true });
  const [open, setOpen] = useState<Meeting | 'new' | null>(null);
  const who = params.get('lead');
  const close = () => { setOpen(null); setParams({}, { replace: true }); };
  const error = meetings.error || leads.error || clients.error;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!meetings.data || !leads.data || !clients.data) return <Loading />;
  const nameOf = (m: Meeting) => { const l = leads.data!.find((x) => x.id === m.lead_id); return l ? l.company || l.name : clients.data!.find((x) => x.id === m.client_id)?.name ?? ''; };
  const planned = meetings.data.filter((m) => m.status === 'planned'), past = meetings.data.filter((m) => m.status !== 'planned').reverse();
  const rows = (list: Meeting[]) => <div className="list">{list.map((m) => <button key={m.id} onClick={() => setOpen(m)}><div className="grow"><b>{nameOf(m)}</b><span className="muted small">{m.title}, {at(m.starts_at)}{m.next_step && `. Next: ${m.next_step}`}</span></div>
    {m.status === 'planned' ? new Date(m.starts_at) < new Date() ? <Tag tone="warn">Add notes</Tag> : <Tag tone="info">Planned</Tag> : <Tag tone={m.status === 'done' ? 'good' : ''}>{m.status === 'done' ? 'Done' : 'Cancelled'}</Tag>}</button>)}</div>;
  return (
    <>
      <Head title="Meetings" actions={<button className="btn primary" onClick={() => setOpen('new')}><Plus size={17} aria-hidden />Plan a meeting</button>}>Learn what a lead needs before you write a proposal, and keep the notes in one place.</Head>
      <Panel title="Planned" icon={CalendarDays}>{planned.length ? rows(planned) : <Empty title="No meetings are planned.">Plan one with a qualified lead.</Empty>}</Panel>
      {past.length > 0 && <Panel title="Past">{rows(past)}</Panel>}
      {(open || who) && <MeetingForm meeting={open && open !== 'new' ? open : undefined} lead={who} leads={leads.data} clients={clients.data} onClose={close} />}
    </>
  );
}

function MeetingForm({ meeting: m, lead, leads, clients, onClose }: { meeting?: Meeting; lead: string | null; leads: Lead[]; clients: Client[]; onClose: () => void }) {
  return (
    <Modal title={m ? 'Meeting' : 'Plan a meeting'} onClose={onClose}>
      <Form submit={m ? 'Save meeting' : 'Plan meeting'} onSubmit={async ({ who, starts_at, ...d }) => {
        const row = { ...d, ...readWho(who), starts_at: new Date(starts_at).toISOString() };
        if (m) await store.update('meetings', { id: m.id }, row); else await store.insert('meetings', { status: 'planned', next_step: '', ...row });
        refresh('meetings'); toast('Meeting saved'); onClose();
      }} extra={m && <>
        {m.lead_id && <Link className="btn" to={`/proposals?lead=${m.lead_id}`}>Write a proposal</Link>}
        <button type="button" className="btn plain danger" onClick={async () => { if (!sure('Delete this meeting and its notes?')) return; await store.remove('meetings', m.id); refresh('meetings'); onClose(); }}>Delete</button></>}>
        <WhoField leads={leads} clients={clients} start={m ? (m.lead_id ? `lead:${m.lead_id}` : `client:${m.client_id}`) : lead ? `lead:${lead}` : undefined} />
        <div className="two">
          <Field label="About"><input name="title" required maxLength={200} defaultValue={m?.title ?? 'Discovery call'} /></Field>
          <Field label="When"><input name="starts_at" type="datetime-local" required defaultValue={m ? local(new Date(m.starts_at)) : tomorrow()} /></Field>
        </div>
        <Field label="Where" hint="A Google Meet link, a phone number or an address."><input name="place" maxLength={500} defaultValue={m?.place} /></Field>
        <Field label="Notes" hint="Write the answers under each question."><textarea name="notes" rows={8} defaultValue={m?.notes ?? QUESTIONS} /></Field>
        {m && <div className="two">
          <Field label="Next step"><input name="next_step" maxLength={300} defaultValue={m.next_step} /></Field>
          <Field label="Status"><select name="status" defaultValue={m.status}><option value="planned">Planned</option><option value="done">Done</option><option value="cancelled">Cancelled</option></select></Field>
        </div>}
      </Form>
    </Modal>
  );
}
