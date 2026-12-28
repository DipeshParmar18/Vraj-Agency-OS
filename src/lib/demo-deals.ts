import { addDays, addMonths, agreementText, invoiceTotals, monthStart, ONBOARDING, PROPOSAL_TERMS, scopeFor, termEnd, type Invoice, type Item, type Party } from '../../shared/deals.js';
import { daysAgo } from '../../shared/metrics.js';

// Sample records for the preview, from the first meeting to the last payment. All of it is invented.
type Row = Record<string, any>;
const id = () => crypto.randomUUID();
export const demoBusiness = { business_name: 'Vraj Digital Marketing Ai Agency', business_address: '1 Sample Road, Sample City', business_state: 'Gujarat', business_email: 'hello@example.com', business_phone: '', business_gstin: '', sac_code: '', tax_percent: 0, upi_id: 'sample@upi', bank_details: '', invoice_prefix: 'VDM', payment_days: 7 };
const from: Party = { name: demoBusiness.business_name, address: demoBusiness.business_address, state: demoBusiness.business_state, email: demoBusiness.business_email, upi: demoBusiness.upi_id, currency: 'INR' };
const party = (c: Row): Party => ({ name: c.name, contact: c.contact_name, address: c.address, state: c.state, email: c.email, phone: c.phone, gstin: c.gstin });

export function demoDeals(c: { solar: Row; dental: Row; home: Row }, leads: Row[]): Record<string, Row[]> {
  const today = daysAgo(0), month = monthStart(today), at = new Date().toISOString();
  Object.assign(c.solar, { contact_name: 'A. Sample', email: 'solar@example.com', phone: '', address: '2 Sample Street', state: 'Gujarat', gstin: '', lead_id: null });
  Object.assign(c.dental, { contact_name: 'B. Sample', email: 'dental@example.org', phone: '', address: '3 Sample Street', state: 'Maharashtra', gstin: '', lead_id: null });
  Object.assign(c.home, { contact_name: '', email: 'home@example.net', phone: '', address: '', state: '', gstin: '', lead_id: null });
  const invoice = (n: number, cl: Row, back: number, items: Item[]) => ({ id: id(), client_id: cl.id, proposal_id: null, number: `VDM/SAMPLE/000${n}`, issue_date: addDays(today, -back), due_date: addDays(today, 7 - back), for_month: null as string | null, items, tax_percent: 0, notes: '', status: 'issued', bill_from: from, bill_to: party(cl), last_reminded_on: null, created_at: new Date(Date.now() - back * 86_400_000).toISOString() });
  const invoices = [invoice(3, c.solar, 3, [{ text: 'Digital marketing services', qty: 1, price: 45000 }]), invoice(2, c.dental, 21, [{ text: 'Digital marketing services', qty: 1, price: 30000 }]), invoice(1, c.solar, 34, [{ text: 'Digital marketing services', qty: 1, price: 45000 }])];
  invoices[0].for_month = month;
  const started = addMonths(today, -5), ends = termEnd(started, 6);
  return {
    meetings: [{ id: id(), lead_id: leads[1].id, client_id: null, title: 'Discovery call', starts_at: new Date(Date.now() + 90_000_000).toISOString(), place: '', notes: '', next_step: '', status: 'planned', created_at: at }],
    proposals: [{ id: id(), lead_id: leads[0].id, client_id: null, to_name: leads[0].company, title: 'Digital marketing proposal', goal: 'More enquiries for home interiors, and a website that shows recent projects.', scope: scopeFor(['web', 'meta_ads']), timeline: 'Week 1: page plan and access.\nWeek 4: website goes live.\nEvery month: improvements and a report.', terms: PROPOSAL_TERMS, items: [{ text: 'Web Development', qty: 1, price: 40000, monthly: false }, { text: 'Meta Ads', qty: 1, price: 20000, monthly: true }], valid_until: addDays(today, 10), status: 'sent', sent_on: addDays(today, -4), created_at: at }],
    agreements: [{ id: id(), client_id: c.dental.id, proposal_id: null, title: 'Digital marketing agreement', start_date: started, end_date: ends, status: 'signed', signed_by: 'B. Sample', signed_on: started, created_at: at, body: agreementText({ agency: demoBusiness.business_name, client: c.dental.name, scope: scopeFor(c.dental.services), monthly: '₹30,000', once: '', start: started, end: ends, paymentDays: 7 }) }],
    checklist_items: ONBOARDING.map(([title, help], position) => ({ id: id(), client_id: c.home.id, phase: 'onboarding', position, title, help, done_on: position < 2 ? today : null, created_at: at })),
    reports: [], invoices,
    payments: [{ id: id(), invoice_id: invoices[2].id, amount: 45000, paid_on: addDays(today, -28), method: 'upi', reference: 'Sample', created_at: at }],
  };
}

export const DEAL_DEFAULTS: Record<string, Row> = {
  meetings: { place: '', notes: '', next_step: '' }, proposals: { client_id: null }, agreements: { status: 'draft', signed_by: '', signed_on: null }, checklist_items: { done_on: null },
  invoices: { number: '', status: 'draft', notes: '', bill_from: {}, bill_to: {}, for_month: null, proposal_id: null, last_reminded_on: null },
};
/** In the live app the database gives the number and locks the invoice. The preview only imitates it. */
export function demoIssue(row: Row, patch: Row, tables: Record<string, Row[]>) {
  if (row.status !== 'draft' || patch.status !== 'issued') return patch;
  if (!invoiceTotals(row as Invoice).total) throw new Error('Add at least one line before you issue the invoice.');
  return { ...patch, number: `VDM/SAMPLE/${String(tables.invoices.filter((i) => i.number).length + 1).padStart(4, '0')}`, bill_from: from, bill_to: party(tables.clients.find((c) => c.id === row.client_id)!) };
}
