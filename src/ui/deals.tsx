import { Copy, Mail, MessageCircle, Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { mailto, whatsapp, type Item } from '../../shared/deals.js';
import { businessOf } from '../lib/deals.js';
import { refresh, store } from '../lib/store.js';
import type { Client, Lead, Settings } from '../lib/types.js';
import { attempt, Field, Form, Modal, Notice, toast } from './bits.js';

/** The price lines of a proposal or an invoice. */
export function ItemsEditor({ items, onChange, monthly }: { items: Item[]; onChange: (items: Item[]) => void; monthly?: boolean }) {
  const set = (i: number, patch: Partial<Item>) => onChange(items.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <div className={`lines ${monthly ? '' : 'once'}`}>
      {items.map((x, i) => (
        <div className="line" key={i}>
          <input aria-label={`Line ${i + 1}`} placeholder="What it is for" maxLength={300} required value={x.text} onChange={(e) => set(i, { text: e.target.value })} />
          <input aria-label={`Line ${i + 1} quantity`} type="number" min={0.01} step="any" required value={x.qty || ''} onChange={(e) => set(i, { qty: Number(e.target.value) })} />
          <input aria-label={`Line ${i + 1} price`} placeholder="Price" type="number" min={0} step="0.01" required value={x.price || ''} onChange={(e) => set(i, { price: Number(e.target.value) })} />
          {monthly && <label className="check"><input type="checkbox" checked={Boolean(x.monthly)} onChange={(e) => set(i, { monthly: e.target.checked })} />Each month</label>}
          <button type="button" className="btn plain icon" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><X size={17} /></button>
        </div>
      ))}
      <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={() => onChange([...items, { text: '', qty: 1, price: 0, ...(monthly ? { monthly: false } : {}) }])}><Plus size={16} aria-hidden />Add line</button>
    </div>
  );
}

/** A ready message to check and send from the owner's own email or WhatsApp. The app never sends it. */
export function SendModal({ title, start, email = '', phone = '', attachment, children, onSent, onClose }: {
  title: string; start: { subject: string; body: string }; email?: string; phone?: string; attachment?: string; children?: ReactNode; onSent?: () => Promise<unknown>; onClose: () => void;
}) {
  const [subject, setSubject] = useState(start.subject), [body, setBody] = useState(start.body), [busy, setBusy] = useState(false);
  const chat = whatsapp(phone, body);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        {attachment && <Notice>Save the PDF first and attach it yourself. <a href={attachment} target="_blank" rel="noopener">Open it to save as PDF</a></Notice>}
        {children}
        <Field label="Subject"><input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Message" hint="Check it and change it in your own words."><textarea rows={9} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        {!email && !chat && <p className="muted small">No email or phone number is saved, so copy the text instead.</p>}
        <div className="row">
          {chat && <a className="btn" href={chat} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden />Open in WhatsApp</a>}
          {email && <a className="btn" href={mailto(email, subject, body)}><Mail size={16} aria-hidden />Open in email</a>}
          <button className="btn" onClick={() => attempt(() => navigator.clipboard.writeText(body), 'Copied')}><Copy size={16} aria-hidden />Copy</button>
          {onSent && <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); if (await attempt(onSent, 'Saved as sent')) onClose(); else setBusy(false); }}>I sent it</button>}
        </div>
      </div>
    </Modal>
  );
}

export function BusinessForm({ settings, onClose }: { settings?: Settings; onClose: () => void }) {
  const b = businessOf(settings);
  return (
    <Modal title="Your business details" onClose={onClose}>
      <Form submit="Save details" onSubmit={async (d) => {
        await store.update('settings', { id: true }, { ...d, business_gstin: d.business_gstin.toUpperCase(), invoice_prefix: d.invoice_prefix.toUpperCase(), tax_percent: Number(d.tax_percent) || 0, payment_days: Number(d.payment_days) });
        refresh('settings'); toast('Details saved'); onClose();
      }}>
        <p className="muted">These are printed on proposals, agreements and invoices. Issued invoices keep the details they were issued with.</p>
        <Field label="Business name"><input name="business_name" required maxLength={200} defaultValue={b.business_name} /></Field>
        <Field label="Address"><textarea name="business_address" rows={2} style={{ minHeight: 64 }} maxLength={500} defaultValue={b.business_address} /></Field>
        <div className="two">
          <Field label="Email"><input name="business_email" type="email" defaultValue={b.business_email} /></Field>
          <Field label="Phone"><input name="business_phone" type="tel" defaultValue={b.business_phone} /></Field>
          <Field label="UPI ID" hint="Invoices then show a QR code to pay."><input name="upi_id" pattern="[A-Za-z0-9._\-]+@[A-Za-z0-9.\-]+" placeholder="name@bank" defaultValue={b.upi_id} /></Field>
          <Field label="Days to pay"><input name="payment_days" type="number" min={0} max={120} step={1} required defaultValue={b.payment_days} /></Field>
        </div>
        <Field label="Bank details" hint="Account name, number and IFSC, as you want them on the invoice."><textarea name="bank_details" rows={2} style={{ minHeight: 64 }} maxLength={500} defaultValue={b.bank_details} /></Field>
        <div className="two">
          <Field label="GSTIN" hint="Leave empty if you are not registered. GST is then never added."><input name="business_gstin" minLength={15} maxLength={15} pattern="[A-Za-z0-9]{15}" defaultValue={b.business_gstin} /></Field>
          <Field label="State" hint="Decides CGST and SGST, or IGST."><input name="business_state" defaultValue={b.business_state} /></Field>
          <Field label="GST %"><input name="tax_percent" type="number" min={0} max={100} step="0.01" defaultValue={b.tax_percent} /></Field>
          <Field label="SAC code" hint="Ask your accountant which one fits."><input name="sac_code" inputMode="numeric" maxLength={8} defaultValue={b.sac_code} /></Field>
          <Field label="Invoice number starts with"><input name="invoice_prefix" required maxLength={5} pattern="[A-Za-z0-9]{1,5}" defaultValue={b.invoice_prefix} /></Field>
        </div>
      </Form>
    </Modal>
  );
}

/** Who to write to and what to print on this client's invoices. */
export function ContactForm({ client, onClose }: { client: Client; onClose: () => void }) {
  return (
    <Modal title={`Contact and billing: ${client.name}`} onClose={onClose}>
      <Form submit="Save details" onSubmit={async (d) => { await store.update('clients', { id: client.id }, { ...d, gstin: d.gstin.toUpperCase() }); refresh('clients'); toast('Details saved'); onClose(); }}>
        <div className="two">
          <Field label="Contact person"><input name="contact_name" maxLength={200} defaultValue={client.contact_name} /></Field>
          <Field label="Email"><input name="email" type="email" defaultValue={client.email} /></Field>
          <Field label="Phone"><input name="phone" type="tel" defaultValue={client.phone} /></Field>
          <Field label="State"><input name="state" defaultValue={client.state} /></Field>
        </div>
        <Field label="Billing address"><textarea name="address" rows={2} maxLength={500} defaultValue={client.address} /></Field>
        <Field label="GSTIN" hint="Only if they are registered."><input name="gstin" minLength={15} maxLength={15} pattern="[A-Za-z0-9]{15}" defaultValue={client.gstin} /></Field>
      </Form>
    </Modal>
  );
}

/** One list for "who is this for": open leads first, then clients. The value is lead:ID or client:ID. */
export const WhoField = ({ leads, clients, start }: { leads: Lead[]; clients: Client[]; start?: string }) => (
  <Field label="Who is it for?"><select name="who" required key={leads.length + clients.length} defaultValue={start ?? ''}>
    <option value="" disabled>Choose a lead or client</option>
    <optgroup label="Leads">{leads.filter((l) => !['won', 'lost'].includes(l.stage) || start === `lead:${l.id}`).map((l) => <option key={l.id} value={`lead:${l.id}`}>{l.company || l.name}</option>)}</optgroup>
    <optgroup label="Clients">{clients.filter((c) => c.status !== 'ended').map((c) => <option key={c.id} value={`client:${c.id}`}>{c.name}</option>)}</optgroup>
  </select></Field>
);
export const readWho = (who: string) => { const [kind, id] = who.split(':'); return { lead_id: kind === 'lead' ? id : null, client_id: kind === 'client' ? id : null }; };
