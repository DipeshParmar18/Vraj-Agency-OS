/** From a qualified lead to the final payment: the records, the sums and the standard texts. */
import { sourceById, SOURCES, type MetricRow } from './metrics.js';

export interface Meeting { id: string; lead_id: string | null; client_id: string | null; title: string; starts_at: string; place: string; notes: string; next_step: string; status: 'planned' | 'done' | 'cancelled'; created_at: string }
/** A price line. In a proposal, `monthly` lines repeat and the others are paid once. */
export interface Item { text: string; qty: number; price: number; monthly?: boolean }
export interface Proposal { id: string; lead_id: string | null; client_id: string | null; to_name: string; title: string; goal: string; scope: string; timeline: string; terms: string; items: Item[]; valid_until: string | null; status: 'draft' | 'sent' | 'accepted' | 'declined'; sent_on: string | null; created_at: string }
export interface Agreement { id: string; client_id: string; proposal_id: string | null; title: string; body: string; start_date: string; end_date: string | null; status: 'draft' | 'sent' | 'signed' | 'ended'; signed_by: string; signed_on: string | null; created_at: string }
export interface ChecklistItem { id: string; client_id: string; phase: 'onboarding' | 'closing'; position: number; title: string; help: string; done_on: string | null }
export interface Figure { source: string; label: string; value: string; before: string; change: number | null; good: boolean | null }
export interface Report { id: string; client_id: string; month: string; summary: string; work_done: string; next_steps: string; figures: Figure[]; status: 'draft' | 'sent'; created_at: string }
export interface Party { name?: string; contact?: string; address?: string; state?: string; email?: string; phone?: string; gstin?: string; sac?: string; upi?: string; bank?: string; currency?: string }
export interface Invoice { id: string; client_id: string | null; proposal_id: string | null; number: string; issue_date: string; due_date: string; for_month: string | null; items: Item[]; tax_percent: number; notes: string; status: 'draft' | 'issued' | 'cancelled'; bill_from: Party; bill_to: Party; last_reminded_on: string | null; created_at: string }
export interface Payment { id: string; invoice_id: string; amount: number; paid_on: string; method: string; reference: string; created_at: string }
export interface Business { business_name: string; business_address: string; business_state: string; business_email: string; business_phone: string; business_gstin: string; sac_code: string; tax_percent: number; upi_id: string; bank_details: string; invoice_prefix: string; payment_days: number }
export interface ClientContact { lead_id: string | null; contact_name: string; email: string; phone: string; address: string; state: string; gstin: string }

export const METHODS = [['upi', 'UPI'], ['bank', 'Bank transfer'], ['cash', 'Cash'], ['card', 'Card'], ['cheque', 'Cheque'], ['tds', 'TDS held back by the client'], ['other', 'Other']] as const;

// Sums -----------------------------------------------------------------------------
// Money is added up in paise, because adding fractions of a rupee drifts.
const paise = (n: number) => Math.round(Number(n) * 100);
const lineTotal = (i: Item) => Math.round(Number(i.qty) * paise(i.price));
export const lineAmount = (i: Item) => lineTotal(i) / 100;
const sum = (items: Item[]) => items.reduce((s, i) => s + lineTotal(i), 0);

export function proposalTotals(items: Item[]) {
  return { monthly: sum(items.filter((i) => i.monthly)) / 100, once: sum(items.filter((i) => !i.monthly)) / 100 };
}

const same = (a = '', b = '') => a.trim().toLowerCase() === b.trim().toLowerCase();
/** GST is split into CGST and SGST inside one state, and is one IGST amount between states. */
export function invoiceTotals(inv: Pick<Invoice, 'items' | 'tax_percent' | 'bill_from' | 'bill_to'>) {
  const base = sum(inv.items), rate = Number(inv.tax_percent);
  const local = Boolean(inv.bill_from.state && inv.bill_to.state) && same(inv.bill_from.state, inv.bill_to.state);
  const parts: [string, number][] = !rate ? [] : local
    ? [[`CGST ${rate / 2}%`, Math.round(base * rate / 200)], [`SGST ${rate / 2}%`, Math.round(base * rate / 200)]]
    : [[`IGST ${rate}%`, Math.round(base * rate / 100)]];
  return { subtotal: base / 100, taxes: parts.map(([label, n]) => [label, n / 100] as const), total: (base + parts.reduce((s, [, n]) => s + n, 0)) / 100 };
}

export type InvoiceState = 'draft' | 'cancelled' | 'paid' | 'overdue' | 'part' | 'unpaid';
export interface Balance { total: number; paid: number; due: number; state: InvoiceState; daysLate: number }
export function balanceOf(inv: Invoice, payments: Payment[], today: string): Balance {
  const total = invoiceTotals(inv).total;
  const paid = payments.filter((p) => p.invoice_id === inv.id).reduce((s, p) => s + paise(p.amount), 0) / 100;
  const due = inv.status === 'issued' ? Math.max(0, paise(total) - paise(paid)) / 100 : 0;
  const daysLate = due ? Math.max(0, daysBetween(inv.due_date, today)) : 0;
  const state = inv.status !== 'issued' ? inv.status : !due ? 'paid' : daysLate ? 'overdue' : paid ? 'part' : 'unpaid';
  return { total, paid, due, state, daysLate };
}

// Dates are plain YYYY-MM-DD text, so a time zone can never move them by a day.
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);
export const addDays = (d: string, n: number) => new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10);
export const monthStart = (d: string, back = 0) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10); };
/** The same day some months later, or the last day of that month when it is shorter. */
export function addMonths(d: string, n: number) {
  const first = monthStart(d, -n), last = Number(addDays(monthStart(first, -1), -1).slice(8));
  return `${first.slice(0, 8)}${String(Math.min(Number(d.slice(8)), last)).padStart(2, '0')}`;
}
/** A term of whole months ends the day before it would start again. */
export const termEnd = (start: string, months: number) => addDays(addMonths(start, months), -1);
export const monthName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Sending --------------------------------------------------------------------------
/** A WhatsApp link that opens the chat with the text filled in. A 10-digit number is taken as Indian. */
export function whatsapp(phone: string, text: string) {
  let n = phone.replace(/\D/g, '').replace(/^0+/, '');
  if (n.length === 10) n = `91${n}`;
  return n.length >= 11 && n.length <= 15 ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
export const mailto = (email: string, subject: string, body: string) => `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
/** What a UPI app reads from the QR code on an invoice. */
export const upiLink = (id: string, name: string, amount: number, note: string) => `upi://pay?pa=${id}&pn=${encodeURIComponent(name)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;

/** Polite at first, and firmer as the invoice gets older. It never threatens. */
export function reminder(inv: Invoice, due: string, daysLate: number) {
  const hello = `Hello${inv.bill_to.contact ? ` ${inv.bill_to.contact}` : ''},`;
  const about = `invoice ${inv.number} for ${due}`;
  const pay = inv.bill_from.upi ? `\n\nYou can pay by UPI to ${inv.bill_from.upi}. Please add the invoice number as the note.` : '';
  const text = daysLate === 0 ? `This is a short reminder that ${about} is due on ${longDate(inv.due_date)}.`
    : daysLate <= 14 ? `The due date of ${about} was ${longDate(inv.due_date)}. Could you please check it? If you have already paid, please send me the payment reference.`
      : `${about[0].toUpperCase()}${about.slice(1)} is now ${daysLate} days late. Please tell me the date you will pay, or if something about the invoice is stopping you.`;
  return { subject: `Payment for invoice ${inv.number}`, body: `${hello}\n\n${text}${pay}\n\nThank you,\n${inv.bill_from.name}` };
}

// Standard texts --------------------------------------------------------------------
const SCOPES: Record<string, string[]> = {
  google_ads: ['Google Ads: account and campaign setup, keywords, ad copy and negative keywords', 'Google Ads: weekly checks of spend, search terms and bids'],
  seo: ['SEO: website audit, keyword plan, and on-page and technical fixes', 'SEO: Google Business Profile and AI search improvements'],
  meta_ads: ['Meta Ads: audiences, creatives and campaign setup on Facebook and Instagram', 'Meta Ads: regular creative tests'],
  content: ['Content: monthly plan, articles, website copy and emails'],
  social: ['Social media: profile setup, monthly plan, posts, reels and captions'],
  web: ['Website: page plan, design, build, mobile checks and launch', 'Website: contact form and visitor tracking setup'],
  analytics: ['Tracking: GA4, Search Console and Microsoft Clarity setup and checks'],
};
export const scopeFor = (services: string[]) => [...services.flatMap((s) => SCOPES[s] ?? []), 'A written report every month'].join('\n');

export const PROPOSAL_TERMS = `Advertising spend is paid by you directly to Google or Meta. It is not part of our fee.
Your accounts, website and data stay in your name.
We do not promise rankings, leads or sales, because they also depend on the market and on your business.
Work starts after the agreement is signed and the first invoice is paid.`;

/** A plain starting text. The page tells the owner to have it checked before relying on it. */
export function agreementText(a: { agency: string; client: string; scope: string; monthly: string; once: string; start: string; end: string | null; paymentDays: number }) {
  const fee = [a.monthly && `${a.monthly} each month`, a.once && `${a.once} one time`].filter(Boolean).join(', and ') || 'As agreed in writing';
  return `1. Who this is between
${a.agency} ("the agency") and ${a.client} ("the client").

2. What the agency will do
${a.scope || 'The work agreed in the proposal.'}

3. Dates
Work starts on ${longDate(a.start)}${a.end ? ` and this agreement ends on ${longDate(a.end)}, unless both sides agree in writing to renew it` : ' and ends when the work is delivered and paid for'}.

4. Fee and payment
${fee}. Taxes are added where the law requires them. Each invoice is due within ${a.paymentDays} days. If a payment is more than 15 days late, the agency may pause the work until it is paid.

5. Advertising spend
The client pays Google, Meta and other platforms directly. It is not part of the fee.

6. What the client will do
Give access to the accounts and information needed, answer questions, and approve or correct drafts within 3 working days.

7. Accounts, data and finished work
Accounts and data belong to the client. Finished work belongs to the client once it is paid for.

8. Results
The agency will work with care and skill. It does not promise rankings, leads or sales.

9. Privacy
Each side keeps the other's private information private and uses it only for this work.

10. Ending early
Either side may end this agreement with 30 days' written notice. Work done until the last day is paid for, and the agency hands over access and files.`;
}

export const ONBOARDING: [string, string][] = [
  ['Welcome message sent', 'Say what happens in the first two weeks and who to write to.'],
  ['Billing details saved', 'Legal name, address, state, and GSTIN if they have one.'],
  ['First invoice paid', 'Work starts after this.'],
  ['Goals set', 'Pick one or two numbers for each 30 days.'],
  ['Google Ads and Meta access given', 'Ask to be added as a manager or partner. Never ask for a password.'],
  ['GA4 and Search Console access given', 'Ask to be added as a user.'],
  ['Website access given', 'Ask for a separate login for the agency.'],
  ['Logo, photos and brand colors received', ''],
  ['Tracking tested', 'Send one test enquiry and check that it is counted.'],
  ['Kick-off call held', 'Agree the first month of work and the report day.'],
];
export const CLOSING: [string, string][] = [
  ['Final work delivered', 'Everything in the agreement is done or agreed as dropped.'],
  ['Final report sent', 'Show where the numbers started and where they are now.'],
  ['Final invoice sent', ''],
  ['Final payment received', 'Check Payments. Nothing should be left to pay.'],
  ['Files and accounts handed over', 'Ad accounts, website, tracking and design files.'],
  ['Our access removed', 'Remove the agency from every account.'],
  ['Review and referral asked for', 'Ask while the results are fresh.'],
];

// Monthly report ---------------------------------------------------------------------
/** One whole month against the month before, from the figures that were really collected. */
export function monthFigures(rows: MetricRow[], month: string, show: (n: number, format: 'int' | 'money' | 'decimal' | 'percent') => string): Figure[] {
  const next = monthStart(month, -1), before = monthStart(month, 1);
  return SOURCES.flatMap((s) => s.metrics.flatMap((m) => {
    const mine = rows.filter((r) => r.source === s.id && r.metric === m.key);
    const total = (from: string, to: string) => {
      const list = mine.filter((r) => r.date >= from && r.date < to);
      const all = list.reduce((n, r) => n + Number(r.value), 0);
      return list.length ? { days: list.length, value: m.combine === 'sum' ? all : all / list.length } : null;
    };
    const now = total(month, next), old = total(before, month);
    if (!now) return [];
    // A month with missing days would look like a fall or a rise, so it is not compared.
    const whole = now.days >= daysBetween(month, next) - 1 && old && old.days >= daysBetween(before, month) - 1;
    const change = whole && old.value ? (now.value - old.value) / old.value : null;
    return [{ source: sourceById(s.id)!.name, label: m.label, value: show(now.value, m.format), before: old && whole ? show(old.value, m.format) : '', change,
      good: change == null || m.key === 'cost' || Math.abs(change) < 0.005 ? null : m.lowerIsBetter ? change < 0 : change > 0 }];
  }));
}
