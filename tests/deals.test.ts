import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { addMonths, balanceOf, invoiceTotals, monthFigures, monthStart, proposalTotals, reminder, termEnd, upiLink, whatsapp, type Invoice, type Item, type Payment } from '../shared/deals.js';
import { as, createDb } from './fake-supabase.js';

const item = (price: number, qty = 1): Item => ({ text: 'Work', qty, price });
const invoice = (patch: Partial<Invoice> = {}) => ({ id: 'i', items: [item(1000)], tax_percent: 0, status: 'issued', due_date: '2026-12-10', number: 'VDM/2627/0001', bill_from: { name: 'Us' }, bill_to: { name: 'Them' }, ...patch }) as Invoice;
const paid = (amount: number) => ({ invoice_id: 'i', amount }) as Payment;

describe('sums', () => {
  it('splits GST inside one state and not between states', () => {
    const gst = (a: string, b: string) => invoiceTotals(invoice({ tax_percent: 18, bill_from: { state: a }, bill_to: { state: b } }));
    expect(gst('Gujarat', 'gujarat ')).toEqual({ subtotal: 1000, taxes: [['CGST 9%', 90], ['SGST 9%', 90]], total: 1180 });
    expect(gst('Gujarat', 'Maharashtra').taxes).toEqual([['IGST 18%', 180]]);
    expect(gst('', '').taxes).toEqual([['IGST 18%', 180]]);
  });
  it('adds up in paise', () => {
    expect(invoiceTotals(invoice({ items: [item(0.1), item(0.2)] })).total).toBe(0.3);
    expect(proposalTotals([{ ...item(20000), monthly: true }, item(40000), item(99.99, 3)])).toEqual({ monthly: 20000, once: 40299.97 });
  });
  it('knows what is still to pay', () => {
    expect(balanceOf(invoice(), [], '2026-12-10')).toMatchObject({ due: 1000, state: 'unpaid', daysLate: 0 });
    expect(balanceOf(invoice(), [paid(400)], '2026-12-10')).toMatchObject({ due: 600, state: 'part' });
    expect(balanceOf(invoice(), [paid(400)], '2026-12-13')).toMatchObject({ due: 600, state: 'overdue', daysLate: 3 });
    expect(balanceOf(invoice(), [paid(900), paid(100)], '2027-01-13')).toMatchObject({ due: 0, state: 'paid', daysLate: 0 });
    expect(balanceOf(invoice({ status: 'cancelled' }), [], '2027-01-13')).toMatchObject({ due: 0, state: 'cancelled' });
  });
});

describe('dates and links', () => {
  it('counts months across short months and years', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(termEnd('2026-12-01', 6)).toBe('2027-05-31');
    expect(monthStart('2027-01-15', 1)).toBe('2026-12-01');
    expect(monthStart('2026-12-15', -1)).toBe('2027-01-01');
  });
  it('builds WhatsApp and UPI links', () => {
    expect(whatsapp('098250 12345', 'Hi & bye')).toBe('https://wa.me/919825012345?text=Hi%20%26%20bye');
    expect(whatsapp('+91 98250-12345', 'x')).toContain('wa.me/919825012345');
    expect(whatsapp('12345', 'x')).toBeNull();
    expect(upiLink('me@bank', 'A & B', 1180, 'VDM/2627/0001')).toBe('upi://pay?pa=me@bank&pn=A%20%26%20B&am=1180.00&cu=INR&tn=VDM%2F2627%2F0001');
  });
  it('writes a firmer reminder when an invoice is older', () => {
    expect(reminder(invoice(), '₹1,000', 0).body).toContain('is due on 10 December 2026');
    expect(reminder(invoice(), '₹1,000', 5).body).toContain('already paid');
    expect(reminder(invoice(), '₹1,000', 30).body).toContain('Invoice VDM/2627/0001 for ₹1,000 is now 30 days late');
  });
  it('compares only complete months in a report', () => {
    const days = (month: string, n: number, value: number) => Array.from({ length: n }, (_, d) => ({ client_id: 'c', source: 'gsc', metric: 'clicks', date: `${month}-${String(d + 1).padStart(2, '0')}`, value }));
    const show = (n: number) => String(n);
    expect(monthFigures([...days('2026-10', 31, 10), ...days('2026-11', 30, 20)], '2026-11-01', show)[0]).toMatchObject({ value: '600', before: '310', good: true });
    expect(monthFigures([...days('2026-10', 5, 10), ...days('2026-11', 30, 20)], '2026-11-01', show)[0]).toMatchObject({ value: '600', before: '', change: null });
  });
});

describe('invoices in the database', () => {
  let pg: PGlite;
  let client: string;
  const run = (sql: string, params: unknown[] = []) => as(pg, { role: 'service_role' }, sql, params);
  const draft = async (date = '2026-12-28', tax = 0, month: string | null = null) => (await run("insert into invoices (client_id, issue_date, due_date, items, tax_percent, for_month) values ($1, $2, $2, '[{\"text\":\"Work\",\"qty\":1,\"price\":1000}]', $3, $4) returning id", [client, date, tax, month]))[0].id as string;
  const issue = async (id: string) => (await run("update invoices set status = 'issued' where id = $1 returning *", [id]))[0];
  beforeAll(async () => {
    pg = await createDb();
    client = (await run("insert into clients (name, state) values ('Test client', 'Gujarat') returning id"))[0].id;
  });

  it('gives numbers in order, for each financial year', async () => {
    expect((await issue(await draft())).number).toBe('VDM/2627/0001');
    const second = await issue(await draft('2027-03-31'));
    expect(second).toMatchObject({ number: 'VDM/2627/0002', bill_to: { name: 'Test client', state: 'Gujarat' }, bill_from: { name: 'Vraj Digital Marketing Ai Agency' } });
    expect((await issue(await draft('2027-04-01'))).number).toBe('VDM/2728/0001');
    expect((await issue(await draft('2030-01-01'))).number).toBe('VDM/2930/0001');
  });
  it('locks an issued invoice', async () => {
    const { id } = await issue(await draft());
    await expect(run("update invoices set items = '[]' where id = $1", [id])).rejects.toThrow(/cannot be changed/);
    await expect(run("update invoices set number = 'X' where id = $1", [id])).rejects.toThrow(/cannot be changed/);
    await expect(run('delete from invoices where id = $1', [id])).rejects.toThrow(/Cancel it instead/);
    await run("update invoices set last_reminded_on = '2027-01-01' where id = $1", [id]);
    await run("insert into payments (invoice_id, amount, paid_on) values ($1, 10, '2027-01-01')", [id]);
    await expect(run("update invoices set status = 'cancelled' where id = $1", [id])).rejects.toThrow(/has a payment/);
    await run('delete from payments where invoice_id = $1', [id]);
    await run("update invoices set status = 'cancelled' where id = $1", [id]);
    await expect(run("update invoices set status = 'issued' where id = $1", [id])).rejects.toThrow(/closed/);
  });
  it('refuses GST without a GSTIN, a made-up number and a payment on a draft', async () => {
    const id = await draft('2026-12-28', 18);
    await expect(issue(id)).rejects.toThrow(/GSTIN/);
    await expect(run("update invoices set number = 'X' where id = $1", [id])).rejects.toThrow(/gives the number/);
    await expect(run("insert into payments (invoice_id, amount, paid_on) values ($1, 10, '2027-01-01')", [id])).rejects.toThrow(/Issue the invoice/);
    await expect(run("insert into invoices (issue_date, due_date, number) values ('2026-12-28', '2026-12-28', 'X')")).rejects.toThrow(/starts as a draft/);
    await run('delete from invoices where id = $1', [id]);
  });
  it('never bills one month twice', async () => {
    await draft('2026-12-01', 0, '2026-12-01');
    await expect(draft('2026-12-02', 0, '2026-12-01')).rejects.toThrow(/duplicate key/);
  });
  it('keeps money records when a client is deleted', async () => {
    const before = (await run('select count(*)::int as n from invoices'))[0].n;
    await run('delete from clients where id = $1', [client]);
    expect((await run('select count(*)::int as n, count(client_id)::int as linked from invoices'))[0]).toEqual({ n: before, linked: 0 });
    expect((await run("select detail from audit_log where entity = 'invoices' and detail like 'VDM/2627/0001%'")).length).toBeGreaterThan(0);
  });
});
