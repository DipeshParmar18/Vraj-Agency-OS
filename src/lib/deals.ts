import { addDays, agreementText, balanceOf, CLOSING, monthName, monthStart, ONBOARDING, proposalTotals, termEnd, type Agreement, type Business, type ChecklistItem, type Invoice, type Item, type Payment, type Proposal } from '../../shared/deals.js';
import { addStarterTasks } from '../ui/forms.js';
import { exact, today } from './format.js';
import { refresh, store, useTable } from './store.js';
import type { Client, Lead, Settings } from './types.js';

const BLANK: Business = { business_name: 'Vraj Digital Marketing Ai Agency', business_address: '', business_state: '', business_email: '', business_phone: '', business_gstin: '', sac_code: '', tax_percent: 0, upi_id: '', bank_details: '', invoice_prefix: 'VDM', payment_days: 7 };
/** The agency's own details, for proposals, agreements and invoices. */
export const businessOf = (s?: Settings): Business => ({ ...BLANK, ...s });
export const useBusiness = () => { const { data } = useTable<Settings>('settings'); return { business: businessOf(data?.[0]), ready: Boolean(data) }; };

/** Invoices with what is still to pay on each. */
export function useInvoices() {
  const invoices = useTable<Invoice>('invoices', { order: 'created_at' }), payments = useTable<Payment>('payments', { order: 'paid_on' });
  return {
    error: invoices.error || payments.error, payments: payments.data,
    data: invoices.data && payments.data && invoices.data.map((i) => ({ ...i, ...balanceOf(i, payments.data!, today()) })),
  };
}
export type OpenInvoice = NonNullable<ReturnType<typeof useInvoices>['data']>[number];

/** Drafts show the details as they are now. An issued invoice keeps the ones it was issued with. */
export const withParties = (i: Invoice, b: Business, currency: string, c?: Client): Invoice => (i.status !== 'draft' ? i : {
  ...i,
  bill_from: { name: b.business_name, address: b.business_address, state: b.business_state, email: b.business_email, phone: b.business_phone, gstin: b.business_gstin, sac: b.sac_code, upi: b.upi_id, bank: b.bank_details, currency },
  bill_to: { name: c?.name, contact: c?.contact_name, address: c?.address, state: c?.state, email: c?.email, phone: c?.phone, gstin: c?.gstin },
});

export const retainerItem = (c: Client, month: string): Item => ({ text: `Digital marketing services, ${monthName(month)}`, qty: 1, price: Number(c.monthly_value) });
export const taxFor = (b: Business) => (b.business_gstin ? Number(b.tax_percent) : 0);

export async function draftInvoice(c: Client, b: Business, items: Item[], more: { for_month?: string | null; proposal_id?: string } = {}) {
  const issue_date = today();
  const made = await store.insert('invoices', { client_id: c.id, items, tax_percent: taxFor(b), issue_date, due_date: addDays(issue_date, Number(b.payment_days)), ...more }) as Invoice;
  refresh('invoices');
  return made;
}

/** Retainer clients that have no invoice for this month yet. */
export const toBill = (clients: Client[], invoices: Invoice[], month: string) => clients.filter((c) => c.status === 'active' && c.contract === 'Retainer' && Number(c.monthly_value) > 0
  && !invoices.some((i) => i.client_id === c.id && i.for_month === month && i.status !== 'cancelled'));

export async function startChecklist(clientId: string, phase: ChecklistItem['phase']) {
  const have = await store.list('checklist_items', { eq: { client_id: clientId, phase } }) as ChecklistItem[];
  for (const [position, [title, help]] of (phase === 'onboarding' ? ONBOARDING : CLOSING).entries()) {
    if (!have.some((h) => h.title === title)) await store.insert('checklist_items', { client_id: clientId, phase, position, title, help });
  }
  refresh('checklist_items');
}

/**
 * The client said yes. Sets up everything that follows: the client, its first tasks and checklist, the agreement
 * and the first invoice, both as drafts. Each step looks for what is already there, so it is safe to run again
 * if the connection drops half way. The proposal is marked as accepted last.
 */
export async function acceptProposal(p: Proposal, lead: Lead | undefined, b: Business, d: { start: string; months: number; monthly: number; services: string[] }) {
  const { monthly, once } = proposalTotals(p.items);
  const clients = await store.list('clients') as Client[];
  let client = clients.find((c) => c.id === p.client_id) ?? clients.find((c) => p.lead_id && c.lead_id === p.lead_id);
  if (!client) {
    client = await store.insert('clients', {
      name: p.to_name, industry: '', website: lead?.website ?? '', status: 'onboarding', contract: monthly ? 'Retainer' : 'Project', monthly_value: d.monthly, services: d.services,
      brief: '', notes: '', lead_id: lead?.id ?? null, contact_name: lead && lead.company && lead.company !== lead.name ? lead.name : '', email: lead?.email ?? '', phone: lead?.phone ?? '', address: '', state: '', gstin: '',
    }) as Client;
    await addStarterTasks(client);
  } else await store.update('clients', { id: client.id }, { monthly_value: d.monthly, services: d.services, ...(monthly ? { contract: 'Retainer' } : {}) });
  await store.update('proposals', { id: p.id }, { client_id: client.id });
  if (client.status === 'onboarding') await startChecklist(client.id, 'onboarding');

  const end = d.months ? termEnd(d.start, d.months) : null;
  const agreements = await store.list('agreements', { eq: { client_id: client.id } }) as Agreement[];
  if (!agreements.some((a) => a.proposal_id === p.id)) await store.insert('agreements', {
    client_id: client.id, proposal_id: p.id, title: 'Digital marketing agreement', start_date: d.start, end_date: end,
    body: agreementText({ agency: b.business_name, client: client.name, scope: p.scope, monthly: monthly ? exact(monthly) : '', once: once ? exact(once) : '', start: d.start, end, paymentDays: Number(b.payment_days) }),
  });

  const invoices = await store.list('invoices', { eq: { client_id: client.id } }) as Invoice[];
  if (!invoices.some((i) => i.proposal_id === p.id)) {
    const month = monthStart(d.start), billed = invoices.some((i) => i.for_month === month && i.status !== 'cancelled');
    const items = p.items.filter((i) => !i.monthly || !billed).map((i) => ({ text: i.monthly ? `${i.text}, first month` : i.text, qty: i.qty, price: i.price }));
    if (items.length) await draftInvoice(client, b, items, { proposal_id: p.id, for_month: monthly && !billed ? month : null });
  }
  if (lead) await store.update('leads', { id: lead.id }, { stage: 'won' });
  await store.update('proposals', { id: p.id }, { status: 'accepted' });
  refresh('clients', 'tasks', 'proposals', 'agreements', 'invoices', 'leads');
  return client;
}
