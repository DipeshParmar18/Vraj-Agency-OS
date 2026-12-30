import { ArrowLeft, CalendarDays, Copy, FileText, Globe, Mail, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FINDINGS, firstMessage, hasContact, isHealth, needLevel, PARTS, readCheck, readLevels, scoreLead, verdict, type Levels } from '../../shared/sales.js';
import { day, today } from '../lib/format.js';
import { api, refresh, store, useTable } from '../lib/store.js';
import type { Lead } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Notice, Panel, Tag, toast } from '../ui/bits.js';
import { LeadForm, STAGES } from '../ui/forms.js';
import { Standing } from './Sales.js';

const AGENCY = 'Vraj Digital Marketing Ai Agency';
const FOLLOW_UP_DAYS = 3;

export function SalesLead() {
  const { id = '' } = useParams();
  const go = useNavigate();
  const { data, error } = useTable<Lead>('leads', { order: 'created_at' });
  const [editing, setEditing] = useState(false);
  const lead = data?.find((l) => l.id === id);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  if (!lead) return <Empty title="This lead was not found."><Link className="btn" to="/sales">Go to Sales</Link></Empty>;
  return (
    <>
      <Link to="/sales/leads" className="btn plain" style={{ justifySelf: 'start' }}><ArrowLeft size={16} aria-hidden />All leads</Link>
      <Head title={lead.name} actions={<><button className="btn" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden />Edit details</button><Link className="btn" to={`/meetings?lead=${lead.id}`}><CalendarDays size={16} aria-hidden />Plan a meeting</Link><Link className="btn" to={`/proposals?lead=${lead.id}`}><FileText size={16} aria-hidden />Write a proposal</Link></>}>
        {[lead.company !== lead.name && lead.company, lead.city, lead.phone, lead.email, lead.interest].filter(Boolean).join(', ') || 'No contact details yet'}
      </Head>
      <div className="row"><Standing lead={lead} /><Tag>{STAGES.find(([s]) => s === lead.stage)?.[1]}</Tag><span className="muted small">{verdict(lead)?.why}</span>
        {lead.task_id && <Link className="small" to={`/tasks/${lead.task_id}`}>Found for a task</Link>}{/^https?:/.test(lead.source_url ?? '') && <a className="small" href={lead.source_url} target="_blank" rel="noopener noreferrer">Where it was found</a>}</div>
      {isHealth(lead) && <Notice tone="warn">This looks like a health business. Offer a fixed fee, never a price per lead or patient. Do not offer patient testimonials or before-and-after photos.</Notice>}
      <Check lead={lead} />
      <Score key={`${lead.score_reason}|${lead.notes}|${hasContact(lead)}`} lead={lead} />
      <Message key={lead.notes} lead={lead} />
      {lead.notes && <Panel title="Notes"><p className="pad" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{lead.notes}</p></Panel>}
      {editing && <LeadForm lead={lead} onClose={() => setEditing(false)} onDeleted={() => go('/sales/leads')} />}
    </>
  );
}

function Check({ lead }: { lead: Lead }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const check = readCheck(lead.notes);
  const run = async () => {
    setBusy(true); setProblem('');
    try { await api('site-check', { lead_id: lead.id, today: today() }); refresh('leads'); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  };
  return (
    <Panel title="1. Website check" actions={lead.website && <div className="row"><a href={lead.website} target="_blank" rel="noopener noreferrer">Open website</a><button className="btn" disabled={busy} onClick={run}><Globe size={16} aria-hidden />{busy ? 'Checking' : check ? 'Check again' : 'Check website'}</button></div>}>
      <div className="pad stack">
        {problem && <Notice tone="bad">{problem}</Notice>}
        {!lead.website ? <p className="muted">No website is saved. <a href={`https://www.google.com/search?${new URLSearchParams({ q: lead.company || lead.name })}`} target="_blank" rel="noopener noreferrer">Look on Google</a> before you say they have none.</p>
          : !check ? <p className="muted">Finds problems we can fix, for free. It reads only the first page.</p>
          : <>
            {check.ids.length ? <ul className="findings">{check.ids.map((f) => <li key={f}><span>{FINDINGS[f].label}</span><Tag tone={FINDINGS[f].big ? 'bad' : 'warn'}>{FINDINGS[f].service}</Tag></li>)}</ul> : <p>Nothing obvious found. The website looks fine from the outside.</p>}
            <p className="muted small">Checked {day(check.date)}. Look at the website yourself before you mention a problem, because a check like this can miss things.</p>
          </>}
      </div>
    </Panel>
  );
}

function Score({ lead }: { lead: Lead }) {
  const contact = hasContact(lead), saved = readLevels(lead.score_reason), check = readCheck(lead.notes);
  const [levels, setLevels] = useState<Levels>(() => {
    const start = saved?.levels ?? { need: check ? needLevel(check.ids) : 0, pay: 0, reach: contact ? 1 : 0, fit: 0, timing: 0 };
    return contact ? start : { ...start, reach: 0 };
  });
  const total = scoreLead(levels).score;
  return (
    <Panel title="2. Score" actions={<b className="num">{total} of 100</b>}>
      <div className="pad"><Form submit="Save score" onSubmit={async (d) => { await store.update('leads', { id: lead.id }, scoreLead(levels, d.note)); refresh('leads'); toast('Score saved'); }}>
        <div className="rules">{PARTS.map((p) => (
          <Field key={p.id} label={p.label} hint={p.id === 'need' && !saved && check ? 'Filled in from the website check.' : p.id === 'reach' && !contact ? 'Add a phone number or email first.' : undefined}>
            <select value={levels[p.id]} disabled={p.id === 'reach' && !contact} onChange={(e) => setLevels({ ...levels, [p.id]: Number(e.target.value) })}>{p.levels.map((l, i) => <option key={l} value={i}>{p.points[i]}: {l}</option>)}</select>
          </Field>))}
        </div>
        <Field label="Why" hint="One line, so you remember later."><input name="note" maxLength={300} defaultValue={saved ? saved.note : lead.score_reason} /></Field>
      </Form></div>
    </Panel>
  );
}

function Message({ lead }: { lead: Lead }) {
  const start = firstMessage(lead, AGENCY);
  const [subject, setSubject] = useState(start?.subject ?? '');
  const [body, setBody] = useState(start?.body ?? '');
  const [busy, setBusy] = useState(false);
  const ready = verdict(lead)?.id === 'qualified';
  const sent = async () => {
    setBusy(true);
    await attempt(async () => {
      const due = new Date(Date.now() + FOLLOW_UP_DAYS * 86_400_000).toLocaleDateString('en-CA');
      await store.update('leads', { id: lead.id }, { stage: 'contacted' });
      refresh('leads');
      await store.insert('tasks', { title: `Follow up with ${lead.name}`.slice(0, 300), details: 'Send one short, new point. If they said no, mark the lead as lost and do not write again.', client_id: null, agent_id: 'sales', priority: 'medium', due_date: due });
      refresh('tasks');
    }, `Moved to Contacted. A follow-up is set for ${FOLLOW_UP_DAYS} days from now.`);
    setBusy(false);
  };
  return (
    <Panel title="3. First message">
      <div className="pad stack">
        {lead.stage !== 'new' ? <p className="muted">You already contacted this lead. Look in <Link to="/sales/follow-ups">Follow-ups</Link>.</p>
          : !start ? <p className="muted">Check the website first. The message is built from what the check finds, so it never claims something untrue.{readCheck(lead.notes) && ' This check found no problem, so write your own message.'}</p>
          : <>
            {!ready && <Notice tone="warn">This lead is not qualified yet. It is better to finish the score first.</Notice>}
            {!lead.website && <Notice tone="warn">Look on Google first. Send this only if they really have no website.</Notice>}
            <Field label="Subject"><input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></Field>
            <Field label="Message" hint="Change it in your own words. The app never sends it."><textarea rows={10} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
            <div className="row">
              {lead.email && <a className="btn primary" href={`mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}><Mail size={16} aria-hidden />Open in email</a>}
              <button className="btn" onClick={() => attempt(() => navigator.clipboard.writeText(body), 'Copied')}><Copy size={16} aria-hidden />Copy</button>
              <button className="btn" disabled={busy} onClick={sent}>I sent it</button>
            </div>
          </>}
      </div>
    </Panel>
  );
}
