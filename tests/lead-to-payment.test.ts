import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, expect, it, vi } from 'vitest';
import { balanceOf, scopeFor, type Invoice, type Payment, type Proposal } from '../shared/deals.js';
import { daysAgo } from '../shared/metrics.js';
import { startSession } from '../server/session.js';
import { adminDb } from '../server/http.js';
import { jarvisTools } from '../server/tools.js';
import { acceptProposal, businessOf, toBill } from '../src/lib/deals.js';
import { store } from '../src/lib/store.js';
import type { Lead } from '../src/lib/types.js';
import { as, createDb, SECRET_KEY, supabaseFetch } from './fake-supabase.js';

// The page's own code, through the real server code, into a real database.
let pg: PGlite;
let lose = 0; // the connection drops on this many-th save
beforeAll(async () => {
  pg = await createDb();
  Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SECRET_KEY: SECRET_KEY });
  let cookie = '';
  const { POST } = await import('../api/data.js');
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    if (input !== '/api/data') return supabaseFetch(pg, new Request(input, init));
    if (JSON.parse(init.body).op !== 'list' && lose && !--lose) throw new Error('offline');
    return POST(new Request('https://app.test/api/data', { ...init, headers: { cookie } }));
  });
  cookie = (await startSession(new Request('https://app.test/'), adminDb())).split(';')[0];
});

it('goes from a lead to the final payment, also when the connection drops half way', async () => {
  const lead = await store.insert('leads', { name: 'A. Owner', company: 'Test Studio', phone: '98250 12345', email: 'a@example.com', interest: 'SEO' }) as Lead;
  const p = await store.insert('proposals', { lead_id: lead.id, client_id: null, to_name: 'Test Studio', title: 'Proposal', goal: '', scope: scopeFor(['seo', 'web']), timeline: '', terms: '', status: 'sent', items: [{ text: 'SEO', qty: 1, price: 20000, monthly: true }, { text: 'Website', qty: 1, price: 40000 }] }) as Proposal;
  const yes = () => acceptProposal(p, lead, businessOf(), { start: '2027-01-01', months: 6, monthly: 20000, services: ['seo', 'web'] });
  for (const at of [3, 9, 4]) { lose = at; await expect(yes()).rejects.toThrow(/Could not reach/); }
  lose = 0;
  const client = await yes();
  await yes(); // pressing it again adds nothing

  const rows = (sql: string) => as(pg, { role: 'service_role' }, sql);
  expect(await rows('select name, contact_name, email, contract, status from clients')).toEqual([{ name: 'Test Studio', contact_name: 'A. Owner', email: 'a@example.com', contract: 'Retainer', status: 'onboarding' }]);
  expect((await rows("select count(*)::int as n, count(distinct title)::int as different from checklist_items"))[0]).toEqual({ n: 10, different: 10 });
  expect((await rows("select stage from leads"))[0].stage).toBe('won');
  const [agreement] = await rows('select * from agreements');
  expect(agreement.body).toContain('ends on 30 June 2027');
  expect(agreement.body).toContain('₹20,000 each month, and ₹40,000 one time');

  const invoices = await store.list('invoices') as Invoice[];
  expect(invoices).toHaveLength(1);
  expect(invoices[0].items).toEqual([{ text: 'SEO, first month', qty: 1, price: 20000 }, { text: 'Website', qty: 1, price: 40000 }]);
  await store.update('invoices', { id: invoices[0].id }, { status: 'issued' });
  await store.insert('payments', { invoice_id: invoices[0].id, amount: 50000, paid_on: daysAgo(0), method: 'upi' });

  const active = { ...client, status: 'active' as const };
  const now = await store.list('invoices') as Invoice[];
  expect(toBill([active], now, '2027-01-01')).toEqual([]);
  expect(toBill([active], now, '2027-02-01')).toEqual([active]);

  const tools = jarvisTools({ db: adminDb(), agentId: 'jarvis', client: null }, null) as any[];
  const seen = await tools.find((t) => t.name === 'get_deals_and_money').run({});
  expect(JSON.parse(seen).invoices).toMatchObject([{ status: 'part', total: 60000, still_to_pay: 10000 }]);
  expect(seen).not.toContain('a@example.com');

  await store.insert('payments', { invoice_id: invoices[0].id, amount: 10000, paid_on: daysAgo(0), method: 'tds' });
  expect(balanceOf(now[0], await store.list('payments') as Payment[], daysAgo(0)).state).toBe('paid');
  expect(client.name).toBe('Test Studio');
});
