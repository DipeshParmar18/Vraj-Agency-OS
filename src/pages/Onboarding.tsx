import { ContactRound, PartyPopper } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { ChecklistItem } from '../../shared/deals.js';
import { startChecklist } from '../lib/deals.js';
import { today } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { Client } from '../lib/types.js';
import { attempt, Empty, Head, Loading, Notice, Panel } from '../ui/bits.js';
import { ContactForm } from '../ui/deals.js';

/** A client's checklist, with the steps ticked off by the owner. */
export const Ticks = ({ items }: { items: ChecklistItem[] }) => (
  <ul className="ticks">{[...items].sort((a, b) => a.position - b.position).map((i) => <li key={i.id} className={i.done_on ? 'done' : ''}><label>
    <input type="checkbox" checked={Boolean(i.done_on)} onChange={(e) => { const done_on = e.target.checked ? today() : null; void attempt(async () => { await store.update('checklist_items', { id: i.id }, { done_on }); refresh('checklist_items'); }); }} />
    <span><b>{i.title}</b>{i.help && <span className="muted small">{i.help}</span>}</span></label></li>)}</ul>
);

export function Onboarding() {
  const clients = useTable<Client>('clients', { order: 'created_at' }), steps = useTable<ChecklistItem>('checklist_items', { eq: { phase: 'onboarding' } });
  const [contact, setContact] = useState<Client | null>(null);
  const [busy, setBusy] = useState('');
  const error = clients.error || steps.error;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!clients.data || !steps.data) return <Loading />;
  const mine = (c: Client) => steps.data!.filter((s) => s.client_id === c.id);
  const starting = clients.data.filter((c) => c.status === 'onboarding' || (c.status === 'active' && mine(c).some((s) => !s.done_on)));
  return (
    <>
      <Head title="Onboarding">Collect everything once, so the work can start without waiting.</Head>
      {!starting.length && <div className="panel"><Empty title="Nobody is being onboarded.">A client appears here when they accept a proposal, or when you add one with the status Onboarding.</Empty></div>}
      {starting.map((c) => {
        const list = mine(c), left = list.filter((s) => !s.done_on).length;
        return (
          <Panel key={c.id} title={c.name} actions={<div className="row">
            {list.length > 0 && <span className="muted small num">{list.length - left} of {list.length} done</span>}
            <button className="btn" onClick={() => setContact(c)}><ContactRound size={16} aria-hidden />Contact and billing</button><Link className="btn" to={`/clients/${c.id}/brief`}>Write the brief</Link>
          </div>}>
            {!list.length ? <Empty title="No checklist yet."><button className="btn primary" disabled={busy === c.id} onClick={async () => { setBusy(c.id); await attempt(() => startChecklist(c.id, 'onboarding'), 'Checklist added'); setBusy(''); }}>Start the checklist</button></Empty> : <Ticks items={list} />}
            {list.length > 0 && !left && c.status === 'onboarding' && <div className="pad"><Notice tone="good"><div className="row between">Everything is ready.<button className="btn primary" onClick={() => attempt(async () => { await store.update('clients', { id: c.id }, { status: 'active' }); refresh('clients'); }, `${c.name} is now active`)}><PartyPopper size={16} aria-hidden />Make the client active</button></div></Notice></div>}
          </Panel>
        );
      })}
      {contact && <ContactForm client={contact} onClose={() => setContact(null)} />}
    </>
  );
}
