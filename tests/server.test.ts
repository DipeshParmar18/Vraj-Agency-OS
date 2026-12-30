import type { PGlite } from '@electric-sql/pglite';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientHealth } from '../shared/health.js';
import { agentById } from '../shared/agents.js';
import { scorecard } from '../shared/scorecard.js';
import { starterTasks } from '../shared/tasks.js';
import { clientInsights } from '../src/lib/insights.js';
import { compare, daysAgo } from '../shared/metrics.js';
import { startSession } from '../server/session.js';
import { adminDb } from '../server/http.js';
import { zipSync, strToU8 } from 'fflate';
import { readSkills } from '../src/lib/skills.js';
import { decrypt, encrypt, internalAuth } from '../server/crypto.js';
import { clarityTotals } from '../server/clarity.js';
import { firstMessage, noteCheck, readCheck, readLevels, scoreLead, verdict } from '../shared/sales.js';
import { inspect } from '../server/site-check.js';
import { assertAllowedUrl, isPublicIp, summarizeHtml } from '../server/web-page.js';
import { as, createDb, SECRET_KEY, supabaseFetch } from './fake-supabase.js';

// Background work is collected so a test can wait for it.
const background: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));

const PASSWORD = 'a long test password';
let signedIn = ''; // the cookie of a signed-in browser
const newCookie = async () => (await startSession(new Request('https://app.test/'), adminDb())).split(';')[0];
let pg: PGlite;
const server = { role: 'service_role' } as const;
let claude: ((body: any) => object[])[] = [];
let sent: any[] = [];
let groq: ((body: any) => object | Response)[] = [];
let gemini: ((body: any) => object | Response)[] = [];
let google: (url: string, body: any) => unknown = () => { throw new Error('unexpected Google call'); };

const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const sse = (content: any[], stop: string) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage } },
  ...content.flatMap((b, index) => [
    { type: 'content_block_start', index, content_block: b.type === 'text' ? { type: 'text', text: '' } : { ...b, input: {} } },
    { type: 'content_block_delta', index, delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } },
    { type: 'content_block_stop', index },
  ]),
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 200 } }, { type: 'message_stop' },
];
const claudeSays = (text: string) => () => sse([{ type: 'text', text }], 'end_turn');
const claudeUses = (name: string, input: object) => () => sse([{ type: 'tool_use', id: `t_${name}`, name, input }], 'tool_use');
const answer = (parts: object[], finishReason = 'STOP') => () => ({ candidates: [{ content: { role: 'model', parts }, finishReason }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200 } });
const say = (text: string) => answer([{ text }]);
const use = (name: string, args: object) => answer([{ functionCall: { name, args }, thoughtSignature: 'sig' }]);

// Stands in for Supabase Auth, with one account.
const account = { email: 'me@x.com', exists: false, confirmed: false, password: '', set: false, mails: [] as string[], ended: 0, unchecked: false, fail: '', lastMail: '' };
const jwt = (method: string) => `x.${Buffer.from(JSON.stringify({ amr: [{ method }] })).toString('base64url')}.y`;
async function auth(path: string, req: Request): Promise<Response> {
  expect(req.headers.get('apikey')).toBe(SECRET_KEY);
  const body = await req.json().catch(() => ({}));
  const user = { id: '00000000-0000-4000-8000-000000000009', email: account.email, email_confirmed_at: account.confirmed ? '2026-01-01' : null, app_metadata: { password_set: account.set }, identities: [{}] };
  const no = (status: number, code: string) => Response.json({ code: status, error_code: code, msg: code }, { status });
  if (path === 'settings') return Response.json({ mailer_autoconfirm: account.unchecked });
  if (path === 'signup' && account.fail) return no(429, account.fail);
  if (path === 'signup') {
    if (account.confirmed) return Response.json({ ...user, identities: [] });
    account.exists = true; account.mails.push('confirm');
    return Response.json(user);
  }
  if (path === 'admin/users') return Response.json({ users: [{ ...user, confirmation_sent_at: account.lastMail }] });
  if (path === 'recover') { account.mails.push('reset'); return Response.json({}); }
  if (path === 'token') return body.password === account.password && account.confirmed ? Response.json({ access_token: jwt('password'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user }) : no(400, 'invalid_credentials');
  if (path === 'user') return req.headers.get('authorization')!.split('.').length === 3 ? Response.json(user) : no(403, 'bad_jwt');
  if (path.startsWith('admin/users/')) { account.password = body.password; account.set = body.app_metadata.password_set; return Response.json(user); }
  if (path === 'logout') { if (new URL(req.url).searchParams.get('scope') === 'global') account.ended++; return no(403, 'session_not_found'); }
  throw new Error(path);
}

const PASTED = 'AQ.pasted_key-0123456789', GROQ = `gsk_${'a1'.repeat(20)}`;
beforeAll(async () => {
  pg = await createDb();
  Object.assign(process.env, {
    SUPABASE_URL: 'https://db.test', SUPABASE_SECRET_KEY: SECRET_KEY, GEMINI_API_KEY: 'g',
    APP_URL: 'https://app.test', CRON_SECRET: 'cron-secret', ENCRYPTION_KEY: randomBytes(32).toString('base64'), GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
  });
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host === 'db.test' && url.pathname.startsWith('/auth/v1/')) return auth(url.pathname.slice(9), req);
    if (url.host === 'db.test') return supabaseFetch(pg, req);
    if (url.host === 'app.test') return (await import('../api/worker.js')).POST(req);
    if (url.host === 'generativelanguage.googleapis.com') {
      const body = await req.json();
      if (url.pathname.endsWith(':generateContent')) return Response.json({}, { status: req.headers.get('x-goog-api-key') === PASTED ? 200 : 400 }); // trying a pasted key
      expect(req.headers.get('x-goog-api-key')).toBe(process.env.GEMINI_API_KEY || PASTED);
      sent.push(body);
      const next = gemini.shift();
      if (!next) throw new Error('Gemini was called more often than expected');
      const out = next(body);
      return out instanceof Response ? out : new Response(`data: ${JSON.stringify(out)}\r\n\r\n`);
    }
    if (url.host === 'api.groq.com') {
      const key = req.headers.get('authorization');
      if (url.pathname.endsWith('/models')) return Response.json({}, { status: key === `Bearer ${GROQ}` ? 200 : 401 });
      expect(key).toBe(`Bearer ${GROQ}`);
      const body = await req.json();
      sent.push(body);
      const next = groq.shift();
      if (!next) throw new Error('Groq was called more often than expected');
      const out = next(body);
      return out instanceof Response ? out : Response.json(out);
    }
    if (url.host === 'api.anthropic.com') {
      const body = await req.json();
      sent.push(body);
      const next = claude.shift();
      if (!next) throw new Error('Claude was called more often than expected');
      return new Response(next(body).map((e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    const text = await req.text();
    const out = google(req.url, text && (text.startsWith('{') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text))));
    return out instanceof Response ? out : Response.json(out);
  });
  signedIn = await newCookie();
});
beforeEach(() => { claude = []; groq = []; gemini = []; sent = []; });
afterEach(async () => { while (background.length) await background.shift(); });

const post = (body: unknown, cookie = signedIn) => new Request('https://app.test/api/x', { method: 'POST', headers: { cookie }, body: JSON.stringify(body) });
const settle = async () => { while (background.length) await background.shift(); };

describe('qualifying leads', () => {
  const all = (n: number) => ({ need: n, pay: n, reach: n, fit: n, timing: n });
  const of = (levels: any, contact = true) => ({ ...scoreLead(levels, 'Note'), email: contact ? 'a@b.co' : '', phone: '' });

  it('scores to 100, reads the levels back, and needs a contact and a need', () => {
    expect(scoreLead(all(2)).score).toBe(100);
    expect(scoreLead(all(0)).score).toBe(0);
    expect(readLevels(scoreLead({ ...all(1), pay: 2 }, 'Runs ads. Two shops.').score_reason)).toEqual({ levels: { ...all(1), pay: 2 }, note: 'Runs ads. Two shops.' });
    expect(readLevels('Quick decision.')).toBeNull();
    expect(verdict(of(all(2)))?.id).toBe('qualified');
    expect(verdict(of(all(1)))?.id).toBe('nurture');
    expect(verdict(of(all(0)))?.id).toBe('skip');
    expect(verdict(of(all(2), false))?.id).toBe('missing');
    expect(verdict(of({ ...all(2), need: 0 }))?.id).toBe('missing');
    expect(verdict({ score: null, score_reason: '', email: '', phone: '' })).toBeNull();
  });

  it('finds problems in a page, and keeps one check in the notes', () => {
    const good = `<html><head><title>T</title><meta name="description" content="d"><meta name="viewport" content="w"><script src="https://www.googletagmanager.com/gtm.js"></script></head><body><h1>Hi</h1><a href="tel:1">Call</a></body></html>`;
    expect(inspect(good)).toEqual([]);
    expect(inspect('<html><body><p>Old page</p></body></html>')).toEqual(['mobile', 'contact', 'title', 'description', 'heading', 'tracking']);
    expect(inspect('<title>App</title><div id="root"></div><script src="a.js"></script>')).not.toContain('contact');
    expect(inspect(good.replace('</head>', '<meta name="robots" content="noindex"></head>'))).toEqual(['hidden']);
    const once = noteCheck('Met at a fair.', ['mobile', 'tracking'], '2026-12-01');
    expect(readCheck(once)).toEqual({ date: '2026-12-01', ids: ['mobile', 'tracking'] });
    const twice = noteCheck(once, [], '2026-12-05');
    expect(twice).toContain('Met at a fair.');
    expect(twice.match(/Website check/g)).toHaveLength(1);
    expect(readCheck(twice)).toEqual({ date: '2026-12-05', ids: [] });
    expect(firstMessage({ name: 'A', company: 'A', website: 'https://a.co', notes: twice }, 'Us')).toBeNull();
    expect(firstMessage({ name: 'A', company: 'A', website: 'https://a.co', notes: once }, 'Us')?.body).toContain('phone screens');
  });

  it('checks a lead only for the owner, and scores by the standard for the Sales agent', async () => {
    const { POST } = await import('../api/site-check.js');
    const [{ id }] = await as(pg, server, "insert into leads (name, website) values ('Check me', 'https://www.facebook.com/checkme') returning id");
    expect((await POST(post({ lead_id: id, today: '2026-12-27' }, 'none=1'))).status).toBe(401);
    expect((await POST(post({ lead_id: id, today: '2026-12-27' }))).status).toBe(200);
    expect((await as(pg, server, `select notes from leads where id = '${id}'`))[0].notes).toBe('Website check on 2026-12-27: Only a social media page.');
    const { salesTools } = await import('../server/tools.js');
    const tools = salesTools({ db: adminDb(), agentId: 'sales', client: null }) as any[];
    const result = JSON.parse(await tools.find((t) => t.name === 'score_lead').run({ lead_id: id, ...all(2), reason: 'Busy page' }));
    expect(result).toMatchObject({ score: 80, standing: { id: 'missing' } }); // no contact, so no points for reach
    await as(pg, server, `update leads set website = 'https://127.0.0.1/' where id = '${id}'`);
    expect((await POST(post({ lead_id: id, today: '2026-12-27' }))).status).toBe(422);
    await as(pg, server, `delete from leads where id = '${id}'`);
  });
});

describe('checking a client website', () => {
  it('explains what stops a check, and lets an agent reuse one from the last day', async () => {
    const { POST } = await import('../api/site-check.js');
    const [{ id }] = await as(pg, server, "insert into clients (name) values ('Site') returning id");
    const ask = async (cookie?: string) => { const r = await POST(post({ client_id: id }, cookie)); return [r.status, (await r.json()).error]; };
    expect((await ask('none=1'))[0]).toBe(401);
    expect(await ask()).toEqual([400, expect.stringContaining('No website')]);
    const website = 'https://www.facebook.com/site';
    await as(pg, server, 'update clients set website = $1 where id = $2', [website, id]);
    expect(await ask()).toEqual([422, expect.stringContaining('social media')]);
    const payload = { website, site: website, pages: [], problems: [{ id: 'broken', where: ['/gone'] }], sitemap: null, not_checked: [] };
    await as(pg, server, "insert into source_snapshots (client_id, source, payload) values ($1, 'website', $2)", [id, JSON.stringify(payload)]);
    const { clientTools } = await import('../server/tools.js');
    const run = (client: { id: string; website: string }) => (clientTools({ db: adminDb(), agentId: 'seo', client }) as any[]).find((t) => t.name === 'check_website').run({});
    expect(await run({ id, website })).toContain('/gone');
    await expect(run({ id, website: 'https://www.facebook.com/new' })).rejects.toThrow('social media'); // the address changed, so the old check does not count
    await as(pg, server, 'delete from clients where id = $1', [id]);
  });
});

describe('finding businesses', () => {
  const city = [{ lat: '23.02', lon: '72.57', display_name: 'Ahmedabad, Gujarat, India', boundingbox: ['22.9', '23.1', '72.4', '72.7'] }];
  const elements = [
    { type: 'node', id: 1, tags: { name: 'Quiet Dental' } },
    { type: 'way', id: 2, tags: { name: 'Bright Dental', phone: '+91 1; +91 2', website: 'javascript:alert(1)', 'contact:email': 'hi@bright.example', 'addr:street': 'Ring Road' } },
    { type: 'node', id: 3, tags: { name: 'bright dental', phone: '+91 1' } },
    { type: 'node', id: 4 },
  ];
  const search = async (body: object, cookie?: string) => (await import('../api/places.js')).POST(post(body, cookie));
  let queries: string[] = [];
  beforeEach(() => { queries = []; google = (url, body) => (url.includes('nominatim') ? city : (queries.push(body.data), { elements })); });
  afterEach(() => { google = () => { throw new Error('unexpected Google call'); }; });

  it('lists each business once, best contact details first, and drops unsafe links', async () => {
    const r = await (await search({ type: 'dentists', city: 'Ahmedabad' })).json();
    expect(r).toMatchObject({ area: 'Ahmedabad', more: false });
    expect(r.places.map((p: any) => p.name)).toEqual(['Bright Dental', 'Quiet Dental']);
    expect(r.places[0]).toMatchObject({ phone: '+91 1', email: 'hi@bright.example', website: '', address: 'Ring Road' });
    expect(queries[0]).toContain('["amenity"="dentist"]');
  });

  it('needs a sign-in, keeps typed text out of the query, and explains problems', async () => {
    expect((await search({ type: 'Dentists', city: 'Ahmedabad' }, 'none=1')).status).toBe(401);
    expect(queries).toHaveLength(0);
    await search({ type: 'solar"];out;["', city: 'Ahmedabad' });
    expect(queries[0]).toContain('["name"~"solar.*out",i]');
    google = () => [];
    expect((await search({ type: 'Dentists', city: 'Nowhere' })).status).toBe(404);
    google = (url) => (url.includes('nominatim') ? city : new Response('no', { status: 400 }));
    expect(await (await search({ type: 'Dentists', city: 'Ahmedabad' })).json()).toMatchObject({ error: expect.stringContaining('busy') });
    let tries = 0;
    google = (url) => (url.includes('nominatim') ? city : tries++ ? { elements } : new Response('busy', { status: 504 }));
    expect((await (await search({ type: 'Dentists', city: 'Ahmedabad' })).json()).places).toHaveLength(2);
  });

  it('offers only types the map knows, and notes the service to offer', async () => {
    const { BUSINESS_TYPES, POPULAR_TYPES, placeLead } = await import('../shared/places.js');
    expect(POPULAR_TYPES.filter((t) => !BUSINESS_TYPES[t])).toEqual([]);
    const place = { id: 'node/1', name: 'Quiet Dental', phone: '', email: '', website: '', address: '', map: '' };
    expect(placeLead(place, 'Dentists', 'Ahmedabad', '2026-12-27', 'SEO').notes).toContain('Service to offer: SEO.');
    expect(placeLead(place, 'Dentists', 'Ahmedabad', '2026-12-27').notes).not.toContain('Service to offer');
  });

  it('offers web leads only where the agent can search the web', async () => {
    const { salesTools } = await import('../server/tools.js');
    const names = (web?: boolean) => salesTools({ db: adminDb(), agentId: 'sales', client: null, web }).map((t) => t.name);
    expect(names()).not.toContain('save_web_leads');
    expect(names(true)).toContain('save_web_leads');
  });

  it('writes a lead list that a spreadsheet opens safely', async () => {
    const { leadsCsv } = await import('../src/lib/csv.js');
    const lead = { name: '=HYPERLINK("x")', phone: '+1 (817) 555-0117', email: '', website: '', interest: '+SUM(1)', score: null, score_reason: '', notes: 'Line one\nLine two' } as any;
    const text = leadsCsv([lead]);
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(text).toContain('"+1 (817) 555-0117"');
    expect(text).toContain(`"'+SUM(1)"`);
    expect(text).toContain('"Line one\nLine two"');
  });

  it('lets the Sales agent save a found business once, without seeing its contact details', async () => {
    const { salesTools } = await import('../server/tools.js');
    const tools = salesTools({ db: adminDb(), agentId: 'sales', client: null }) as any[];
    const run = (name: string, input: object) => tools.find((t) => t.name === name).run(input);
    const seen = await run('find_businesses', { type: 'Dentists', city: 'Ahmedabad' });
    expect(seen).toContain('Bright Dental');
    expect(seen).not.toContain('+91 1');
    expect(await run('add_found_lead', { business_id: 'way/2', interest: 'SEO' })).toContain('"saved":true');
    expect(await run('add_found_lead', { business_id: 'way/2', interest: 'SEO' })).toContain('already a lead');
    await expect(run('add_found_lead', { business_id: 'way/99', interest: 'SEO' })).rejects.toThrow();
    const saved = await as(pg, server, "select phone, interest, notes from leads where company = 'Bright Dental'");
    expect(saved).toMatchObject([{ phone: '+91 1', interest: 'SEO', notes: expect.stringContaining('OpenStreetMap') }]);
    await as(pg, server, "delete from leads where company = 'Bright Dental'");
  });
});

describe('secrets', () => {
  it('round-trips, and rejects tampering or a different row', () => {
    const s = encrypt('refresh-token', 'row-1');
    expect(s).not.toContain('refresh-token');
    expect(decrypt(s, 'row-1')).toBe('refresh-token');
    expect(() => decrypt(s, 'row-2')).toThrow();
    expect(() => decrypt(s.slice(0, -4) + 'AAAA', 'row-1')).toThrow();
  });
});

describe('page reader', () => {
  it('stays on the client website', () => {
    expect(assertAllowedUrl('https://www.client.com/a', 'https://client.com').pathname).toBe('/a');
    for (const bad of ['http://client.com', 'https://client.com:8443', 'https://evil.com', 'https://client.com.evil.com', 'https://client.com@evil.com', 'https://127.0.0.1', 'https://[::1]', 'file:///etc/passwd']) {
      expect(() => assertAllowedUrl(bad, 'https://client.com'), bad).toThrow();
    }
  });
  it('refuses private addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:10.0.0.1']) expect(isPublicIp(ip), ip).toBe(false);
    expect(isPublicIp('93.184.216.34')).toBe(true);
  });
  it('summarises a page', () => {
    const s = summarizeHtml(`<head><title>A &amp; B</title><meta name="description" content="It's good"><link rel="canonical" href="https://a.com/"></head><body><h1>Hi <b>there</b></h1><script>bad()</script><img src="x"><a href="/about">x</a></body>`);
    expect(s).toMatchObject({ title: 'A & B', meta_description: "It's good", canonical: 'https://a.com/', h1: ['Hi there'], images_without_alt: 1, links: ['/about'] });
    expect(s.text).not.toContain('bad()');
  });
});

describe('figures', () => {
  it('compares two periods', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ client_id: 'c', source: 'gsc', metric: 'clicks', date: daysAgo(60 - i), value: i < 30 ? 10 : 15 }));
    expect(compare(rows, 'gsc', 30)!.metrics[0]).toMatchObject({ current: 450, previous: 300, change: 0.5 });
  });
  it('gives no health score without data', () => {
    const base = { tasks: [], sources: [], brief: 'x', today: '2026-01-10' };
    expect(clientHealth({ ...base, goals: [] }).score).toBeNull();
    expect(clientHealth({ ...base, goals: [{ client_id: 'c', source: 'gsc', metric: 'clicks', target: 100, current: 50 }] })).toMatchObject({ score: 75 });
    expect(clientHealth({ ...base, goals: [{ client_id: 'c', source: 'gsc', metric: 'position', target: 10, current: 8 }] })).toMatchObject({ score: 100 });
  });
  it('reads Clarity totals', () => {
    expect(clarityTotals([{ metricName: 'Traffic', information: [{ totalSessionCount: '9554' }, { totalSessionCount: '6' }] }])).toEqual({ sessions: 9560, dead_clicks: null, rage_clicks: null });
  });
});

describe('access to the server', () => {
  it('refuses everyone who has not signed in', async () => {
    const forged = `session=${'a'.repeat(43)}`;
    const old = await newCookie();
    await as(pg, server, "update sign_ins set expires_at = now() - interval '1 minute' where created_at = (select max(created_at) from sign_ins)");
    for (const name of ['jarvis', 'agents', 'sources', 'google-start', 'data']) {
      const { POST } = await import(`../api/${name}.ts`);
      for (const cookie of ['', 'session=1.abc', forged, old]) expect((await POST(post({}, cookie))).status, name).toBe(401);
    }
    const bare = (auth: string) => new Request('https://app.test/', { headers: { Authorization: auth } });
    expect((await (await import('../api/cron.js')).GET(bare('Bearer wrong'))).status).toBe(401);
    expect((await (await import('../api/worker.js')).POST(bare(''))).status).toBe(401);
    expect((await (await import('../api/worker.js')).POST(bare(internalAuth()))).status).toBe(202);
  });

  it('emails a link, sets the password, and signs in', async () => {
    const { GET, POST, DELETE } = await import('../api/session.js');
    const call = async (body: object) => { const r = await POST(post(body, '')); return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') ?? '' }; };
    const open = async (cookie: string) => (await (await GET(new Request('https://app.test/', { headers: { cookie: cookie.split(';')[0] } }))).json()).signed_in;
    const signIn = (email = 'me@x.com', password = PASSWORD) => call({ action: 'sign_in', email, password });

    // Nobody can claim the app before the owner's email is set.
    account.confirmed = true;
    expect((await call({ action: 'link', email: 'me@x.com' })).status).toBe(503);
    expect((await call({ action: 'set_password', token: jwt('otp'), password: PASSWORD })).status).toBe(503);
    expect([account.mails, account.password]).toEqual([[], '']);
    account.confirmed = false;
    await as(pg, server, "insert into owner (email) values ('me@x.com')");

    expect((await call({ action: 'link', email: 'ME@x.com' })).body).toEqual({ sent: true });
    expect(account.mails).toEqual(['confirm']);

    // Confirming the email is not enough: the password has to be chosen through the link.
    account.mails = ['confirm']; account.confirmed = true; account.password = PASSWORD;
    expect((await signIn()).status).toBe(401);
    const set = (token: string, password = PASSWORD) => call({ action: 'set_password', token, password });
    expect((await set(jwt('otp'), 'short')).body.error).toContain('12 characters');
    expect((await set(jwt('password'))).status).toBe(401);
    expect((await set('nonsense')).status).toBe(401);
    const first = await set(jwt('otp'));
    expect(first.cookie).toMatch(/HttpOnly; Secure; SameSite=Strict/);
    expect(await open(first.cookie)).toBe(true);
    expect(account.ended).toBe(1);

    // Others get the same answer as the owner, but no email and no way in.
    expect((await call({ action: 'link', email: 'stranger@x.com' })).body).toEqual({ sent: true });
    expect(account.mails).toEqual(['confirm']);
    account.email = 'other@x.com';
    expect((await set(jwt('otp'))).status).toBe(403);
    account.email = 'me@x.com';

    const second = await signIn();
    expect(await open(second.cookie)).toBe(true);
    expect((await signIn('me@x.com', 'wrong')).status).toBe(401);
    account.email = 'other@x.com';
    expect((await signIn('other@x.com')).status).toBe(401);
    account.email = 'me@x.com';

    // A forgotten password: a new link, and every other device is signed out.
    await call({ action: 'link', email: 'me@x.com' });
    expect(account.mails).toEqual(['confirm', 'reset']);
    const third = await set(jwt('otp'), 'another long password');
    expect([await open(first.cookie), await open(second.cookie), await open(third.cookie)]).toEqual([false, false, true]);
    await DELETE(new Request('https://app.test/', { method: 'DELETE', headers: { cookie: third.cookie.split(';')[0] } }));
    expect(await open(third.cookie)).toBe(false);

    for (const k of ['ENCRYPTION_KEY', 'CRON_SECRET', 'GEMINI_API_KEY']) vi.stubEnv(k, ''); // none of these are needed to open the app
    expect(await open((await signIn('me@x.com', 'another long password')).cookie)).toBe(true);
    expect((await (await import('../api/google-start.js')).POST(post({}, (await signIn('me@x.com', 'another long password')).cookie.split(';')[0]))).status).toBe(503);
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    expect(await (await GET(new Request('https://app.test/'))).json()).toEqual({ signed_in: false, missing: ['SUPABASE_SECRET_KEY'], ai: false, starts: false, app: false });
    vi.unstubAllEnvs();
    signedIn = await newCookie();
  });

  it('takes the password at sign-up, but only the browser that typed it can use it', async () => {
    const { POST } = await import('../api/session.js');
    const call = async (body: object, cookie = '') => { const r = await POST(post(body, cookie)); return { body: await r.json(), cookies: r.headers.getSetCookie() }; };
    Object.assign(account, { confirmed: false, set: false, password: '', mails: [] });
    const signUp = (password: string | null, more = {}) => call({ action: 'link', email: 'Me@x.com', password, ...more });
    const open = (cookie: string) => call({ action: 'set_password', token: jwt('otp') }, cookie);
    const kept = (r: { cookies: string[] }) => r.cookies.find((c) => c.startsWith('new_password='))!.split(';')[0];

    const mine = await signUp('chosen at sign-up');
    expect(mine.cookies[0]).toMatch(/HttpOnly; Secure; SameSite=Strict; Max-Age=3600/);
    expect(mine.cookies[0]).not.toContain('chosen');
    await signUp('typed by a stranger');
    account.confirmed = true;

    // Another browser, a changed cookie, and one made for another email are all asked for a password.
    const other = kept(await call({ action: 'link', email: 'stranger@x.com', password: 'typed by a stranger' }));
    for (const cookie of ['', kept(mine).slice(0, -6) + 'AAAAAA', other]) expect((await open(cookie)).body, cookie).toEqual({ signed_in: false });
    expect([account.password, account.set]).toEqual(['', false]);

    const done = await open(kept(mine));
    expect([done.body, account.password, account.set]).toEqual([{ signed_in: true }, 'chosen at sign-up', true]);
    expect(done.cookies.map((c) => c.split('=')[0])).toEqual(['session', 'new_password']);

    // During the wait no email goes out, but the newest password counts. A forgotten one is dropped.
    account.mails = [];
    await open(kept(await signUp('a corrected password', { waiting: true })));
    expect([account.mails, account.password]).toEqual([[], 'a corrected password']);
    expect((await open(kept(await signUp(null)))).body).toEqual({ signed_in: false });
    expect((await call({ action: 'link', email: 'me@x.com' })).cookies).toEqual([]);

    const late = kept(await signUp('chosen too long ago'));
    vi.useFakeTimers({ now: Date.now() + 3_601_000, toFake: ['Date'] });
    try { expect((await open(late)).body).toEqual({ signed_in: false }); } finally { vi.useRealTimers(); }
    await call({ action: 'set_password', token: jwt('otp'), password: 'another long password' });
    signedIn = await newCookie();
    await as(pg, server, 'delete from login_attempts');
  });

  it('explains email problems, and slows down guessing', async () => {
    const { POST } = await import('../api/session.js');
    const call = async (body: object) => { const r = await POST(post(body, '')); return [r.status, (await r.json()).error] as const; };
    account.unchecked = true;
    expect((await call({ action: 'link', email: 'me@x.com' }))[1]).toContain('Confirm email');
    account.unchecked = false; account.fail = 'over_email_send_rate_limit';
    expect((await call({ action: 'link', email: 'me@x.com' }))[1]).toContain('2 emails an hour');
    account.lastMail = new Date(Date.now() - 1_200_000).toISOString();
    const full = await (await POST(post({ action: 'link', email: 'me@x.com' }, ''))).json();
    expect(Date.parse(full.retry_at) - Date.parse(account.lastMail)).toBe(3_600_000);
    account.fail = '';
    await as(pg, server, 'delete from login_attempts');
    for (let i = 0; i < 10; i++) expect((await call({ action: 'sign_in', email: 'me@x.com', password: 'wrong' }))[0]).toBe(401);
    expect((await call({ action: 'sign_in', email: 'me@x.com', password: 'another long password' }))[0]).toBe(429);
  });

  it('lets the pages reach only what they need', async () => {
    const { POST } = await import('../api/data.js');
    const call = async (body: object) => { const r = await POST(post(body)); return [r.status, await r.json()] as const; };
    for (const table of ['app_links', 'app_runs', 'app_run_steps', 'connection_secrets', 'oauth_states', 'login_attempts', 'sign_ins', 'owner', 'ai_usage', 'nothing']) expect((await call({ op: 'list', table }))[0], table).toBe(403);
    expect((await call({ op: 'remove', table: 'audit_log', id: '00000000-0000-4000-8000-000000000001' }))[0]).toBe(403);
    expect((await call({ op: 'call', fn: 'claim_job' }))[0]).toBe(400);
    const [, made] = await call({ op: 'insert', table: 'tasks', row: { title: 'Test' } });
    expect((await call({ op: 'update', table: 'tasks', match: { id: made.data.id }, patch: { status: 'done' } }))[1].data[0].status).toBe('done');
    expect((await call({ op: 'list', table: 'tasks', order: ['created_at'] }))[1].data).toHaveLength(1);
    expect((await call({ op: 'remove', table: 'tasks', id: made.data.id }))[1].data).toHaveLength(1);
  });
});

describe('skill files', () => {
  const file = (name: string, body: string | Uint8Array) => new File([body as BlobPart], name);
  it('reads text files and packages', async () => {
    expect(await readSkills(file('ad-copy_rules.md', 'Short.'))).toEqual([{ title: 'ad copy rules', content: 'Short.' }]);
    expect((await readSkills(file('x.txt', '---\nname: "seo-audit"\ndescription: d\n---\nDo it')))[0].title).toBe('seo audit');
    const zip = zipSync({ 'one/SKILL.md': strToU8('One'), 'one/ref/more.md': strToU8('More'), 'one/run.py': strToU8('bad()'), 'two/SKILL.md': strToU8('Two'), '__MACOSX/x.md': strToU8('junk') });
    expect(await readSkills(file('pack.zip', zip))).toEqual([{ title: 'one', content: 'One\n\n# File: more.md\n\nMore' }, { title: 'two', content: 'Two' }]);
  });
  it('explains what is wrong with a file', async () => {
    await expect(readSkills(file('a.pdf', 'x'))).rejects.toThrow(/cannot be used/);
    await expect(readSkills(file('a.zip', 'x'))).rejects.toThrow(/could not be opened/);
    await expect(readSkills(file('a.md', ' '))).rejects.toThrow(/empty/);
    await expect(readSkills(file('a.md', 'x'.repeat(60_001)))).rejects.toThrow(/too long/);
  });
});

describe('agents', () => {
  let clientId: string;
  beforeAll(async () => { clientId = (await as(pg, server, "insert into clients (name, website, services, brief) values ('Acme', 'https://acme.test', '{seo}', 'Be brief') returning id"))[0].id; });

  it('runs a job from start to a draft waiting for approval, with its skills', async () => {
    await as(pg, server, "insert into agent_skills (agent_id, title, content, enabled) values ('seo', 'Audit', 'Check headings first', true), ('seo', 'Old', 'Unused method', false), ('web', 'Other', 'Not for SEO', true)");
    const { POST } = await import('../api/agents.js');
    gemini = [use('get_client', {}), use('save_draft', { title: 'New title', summary: 's', content: 'c', category: 'Title', impact: 4, effort: 1 }), say('Drafted one title.'), say('{"score": 9, "note": "Ready to use."}')];
    expect((await POST(post({ agent_id: 'seo', client_id: clientId, instruction: 'Find quick wins' }))).status).toBe(200);
    await settle();
    const [job] = await as(pg, server, "select * from agent_jobs where agent_id = 'seo'");
    expect(job).toMatchObject({ status: 'done', result: 'Drafted one title.', error: '', review_score: 9, review_note: 'Ready to use.' });
    expect(job.steps.map((s: any) => s.text)).toEqual(['Reading the task', 'Reading the client brief', 'Writing a draft: New title', 'A senior agent checks the work', 'Score: 9 of 10']);
    expect(sent[3].tools).toBeUndefined();
    expect(JSON.stringify(sent[3].contents)).toContain('New title');
    expect((await as(pg, server, 'select * from work_items'))[0]).toMatchObject({ title: 'New title', status: 'pending', client_id: clientId, job_id: job.id });
    const system = sent[0].systemInstruction.parts[0].text;
    expect(system).toContain('You are Captain America, the SEO specialist');
    expect(system).toContain('Check headings first');
    expect(system).not.toMatch(/Unused method|Not for SEO/);
    expect(JSON.stringify(sent[1].contents)).toContain('Be brief');
    expect(sent[1].contents[1].parts[0].thoughtSignature).toBe('sig');
    expect(JSON.stringify(sent[0].tools)).not.toMatch(/\$schema|additionalProperties/);
    expect(Number((await as(pg, server, 'select ai_requests_today() as n'))[0].n)).toBe(4);
  });

  it('improves weak work at most twice, and never loses it', async () => {
    const { POST } = await import('../api/agents.js');
    const run = async () => { await POST(post({ agent_id: 'seo', client_id: clientId, instruction: 'Write a page' })); await settle(); return (await as(pg, server, 'select * from agent_jobs order by created_at desc limit 1'))[0]; };
    const score = (n: number) => say(`Here it is: {"score": ${n}, "note": "Too thin."}`);
    const improve = (content: string) => (body: any) => { const [, id] = JSON.stringify(body.contents).match(/draft id=\\"([\w-]+)/)!; return use('improve_draft', { draft_id: id, title: 'A page', summary: 's', content })(); };
    gemini = [use('save_draft', { title: 'A page', summary: 's', content: 'v1', category: 'Page', impact: 3, effort: 2 }), say('First.'), score(4), improve('v2'), say('Second.'), score(5), improve('v3'), say('Third.'), score(6)];
    const twice = await run();
    expect(twice).toMatchObject({ status: 'done', result: 'Third.', review_score: 6 });
    expect(gemini).toHaveLength(0);
    expect(await as(pg, server, 'select content, status from work_items where job_id = $1', [twice.id])).toEqual([{ content: 'v3', status: 'pending' }]);

    // The check itself can fail. A draft of another run, or one that the owner has decided on, cannot be changed.
    const other = use('improve_draft', { draft_id: (await as(pg, server, 'select id from work_items where job_id = $1', [twice.id]))[0].id, title: 'Taken', summary: 's', content: 'x' });
    gemini = [say('Work.'), score(3), other, say('Better.'), say('no score here')];
    expect(await run()).toMatchObject({ status: 'done', result: 'Better.', review_score: null });
    expect(await as(pg, server, "select 1 from work_items where title = 'Taken'")).toEqual([]);
    gemini = [say('Work.'), answer([], 'SAFETY')];
    expect(await run()).toMatchObject({ status: 'done', result: 'Work.', review_score: null });
    await as(pg, server, 'delete from work_items where job_id = $1', [twice.id]);
  });

  it('carries on with Groq when Gemini is used up', async () => {
    const sources = async (body: object) => { const r = await (await import('../api/sources.js')).POST(post(body)); return { status: r.status, body: await r.json() }; };
    expect((await sources({ action: 'groq_key', key: 'gsk_short' })).body.error).toContain('does not look like');
    expect((await sources({ action: 'groq_key', key: `gsk_${'b'.repeat(40)}` })).body.error).toContain('did not accept');
    expect((await sources({ action: 'groq_key', key: GROQ })).status).toBe(200);
    expect(JSON.stringify(await as(pg, server, 'select * from ai_keys'))).not.toContain(GROQ);

    const usedUp = () => new Response('{"error":{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}', { status: 429 });
    const chat = (message: object, finish_reason = 'stop') => () => ({ choices: [{ message: { role: 'assistant', content: null, ...message }, finish_reason }], usage: { prompt_tokens: 5, completion_tokens: 5 } });
    const call = (id: string, name: string, args: string) => chat({ tool_calls: [{ id, type: 'function', function: { name, arguments: args } }] }, 'tool_calls');
    const before = Number((await as(pg, server, 'select ai_requests_today() as n'))[0].n);
    await as(pg, server, "insert into agent_skills (agent_id, title, content, enabled) values ('seo', 'Long', $1, true)", ['y'.repeat(30_000)]);
    gemini = [use('get_client', {}), usedUp, usedUp];
    groq = [
      () => new Response('{"error":{"message":"slow down"}}', { status: 429, headers: { 'retry-after': '30' } }), // the second model steps in
      call('c1', 'get_client', '{}'), call('c2', 'save_draft', '{broken'), chat({ content: 'Done on Groq.' }), chat({ content: '{"score": 8, "note": "Good."}' }),
    ];
    await (await import('../api/agents.js')).POST(post({ agent_id: 'seo', client_id: clientId, instruction: 'Check the titles' }));
    await settle();
    const [job] = await as(pg, server, 'select * from agent_jobs order by created_at desc limit 1');
    expect(job).toMatchObject({ status: 'done', result: 'Done on Groq.', review_score: 8 });
    expect(job.steps.map((s: any) => s.text)).toContain('Gemini is at its free limit, so Groq carries on');
    const asked = sent.filter((b) => b.model);
    expect(asked.map((b) => b.model)).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', ...Array(3).fill('openai/gpt-oss-120b')]);
    expect(asked[0].messages[1].content).toContain('after these steps: get_client');
    for (const b of asked) expect(JSON.stringify(b.messages).length).toBeLessThan(20_000);
    expect(asked[3].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c2', content: expect.stringContaining('not valid') });
    expect(Number((await as(pg, server, 'select ai_requests_today() as n'))[0].n)).toBe(before + 1);

    // Without the backup, the message stays as it was.
    expect((await sources({ action: 'remove_groq_key' })).status).toBe(200);
    gemini = [usedUp];
    await (await import('../api/agents.js')).POST(post({ agent_id: 'seo', client_id: clientId, instruction: 'Again' }));
    await settle();
    expect((await as(pg, server, 'select status, error from agent_jobs order by created_at desc limit 1'))[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('used up') });
    await as(pg, server, "delete from agent_skills where title = 'Long'");
  });

  it('keeps Groq requests short', async () => {
    const { fit } = await import('../server/groq.js');
    const long = fit([{ role: 'user', content: 'u'.repeat(9000) }, ...Array.from({ length: 6 }, (_, i) => ({ role: 'tool' as const, tool_call_id: `${i}`, content: 'r'.repeat(5000) }))]);
    expect(long.reduce((n, m) => n + m.content!.length, 0)).toBeLessThan(10_500);
    expect(long.at(-1)!.content).toContain('rrr');
  });

  it('sends a draft back with feedback', async () => {
    const { POST } = await import('../api/agents.js');
    const [item] = await as(pg, server, 'select id from work_items');
    gemini = [say('Revised.')];
    expect((await POST(post({ revise: item.id, feedback: 'Make it shorter' }))).status).toBe(200);
    await settle();
    expect(JSON.stringify(sent[0].contents)).toContain('Make it shorter');
    expect((await as(pg, server, 'select status, feedback from work_items'))[0]).toEqual({ status: 'rejected', feedback: 'Make it shorter' });
  });

  it('lets Jarvis chat and start an agent by its new name', async () => {
    await as(pg, server, "update agent_settings set name = 'Steve' where agent_id = 'seo'");
    const { POST } = await import('../api/jarvis.js');
    gemini = [use('run_agent', { agent_id: 'seo', client_id: clientId, instruction: 'Check titles' }), say('I started Steve.'), say('Nothing to do.')];
    const res = await POST(post({ conversation_id: null, message: 'Start Steve' }));
    const body = await res.text();
    await settle();
    expect(body).toContain('I started Steve.');
    expect(body).toContain('"type":"done"');
    expect(JSON.stringify(sent[0].systemInstruction)).toContain('- Steve: SEO (agent_id seo)');
    expect((await as(pg, server, 'select role, content from messages order by created_at')).map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(await as(pg, server, "select id from agent_jobs where trigger = 'jarvis' and status = 'done'")).toHaveLength(1);
  });

  it('lets Jarvis assign a task, read the scorecards and switch an agent off, but not switch himself off', async () => {
    const { POST } = await import('../api/jarvis.js');
    gemini = [
      use('create_task', { client_id: clientId, agent_id: 'seo', title: 'Write the SEO plan', due_date: '2020-01-01' }),
      use('get_team_scorecards', {}), use('set_agent', { agent_id: 'web', enabled: false }), use('set_agent', { agent_id: 'jarvis', enabled: false }), say('Done.'),
    ];
    expect(await (await POST(post({ conversation_id: null, message: 'Manage the team' }))).text()).toContain('Done.');
    expect(await as(pg, server, "select agent_id, status, created_by from tasks where title = 'Write the SEO plan'")).toEqual([{ agent_id: 'seo', status: 'open', created_by: 'jarvis' }]);
    const cards = JSON.stringify(sent[2].contents);
    expect(cards).toContain('tasks_on_time_percent');
    expect(cards).toMatch(/seo[^}]*overdue\\*":1/);
    expect(await as(pg, server, "select agent_id from agent_settings where not enabled")).toEqual([{ agent_id: 'web' }]);
    await as(pg, server, "update agent_settings set enabled = true");
    await as(pg, server, "delete from tasks where title = 'Write the SEO plan'");
  });

  it('changes something by voice only after a yes to what Jarvis said', async () => {
    const { POST } = await import('../api/jarvis.js');
    const task = { client_id: null, agent_id: 'seo', title: 'Spoken task', due_date: null };
    const made = () => as(pg, server, "select id from tasks where title = 'Spoken task'");
    gemini = [use('create_task', task), say('I will add a spoken task for Captain America. Yes?')];
    const first = await (await POST(post({ conversation_id: null, message: 'Add a spoken task', spoken: true }))).text();
    expect(await made()).toHaveLength(0);
    expect(sent[0].systemInstruction.parts[0].text).toContain('read aloud');
    gemini = [use('create_task', task), say('Added.')];
    await (await POST(post({ conversation_id: first.match(/"conversation_id":"([^"]+)"/)![1], message: 'Yes', spoken: true }))).text();
    expect(await made()).toHaveLength(1);
    await as(pg, server, "delete from tasks where title = 'Spoken task'");
  });

  it('uses Claude only for the agents picked, only when allowed, and only up to the limit', async () => {
    const { POST } = await import('../api/jarvis.js');
    const chat = async () => (await POST(post({ conversation_id: null, message: 'Hi' }))).text();
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    gemini = [say('Free answer')];
    expect(await chat()).toContain('Free answer'); // a key alone changes nothing
    await as(pg, server, 'update settings set daily_claude_requests = 2');
    gemini = [say('Not picked')];
    expect(await chat()).toContain('Not picked');
    await as(pg, server, "update agent_settings set ai = 'claude' where agent_id in ('jarvis', 'sales')");
    claude = [claudeUses('get_agency_overview', {}), claudeSays('Claude answer')];
    expect(await chat()).toContain('Claude answer');
    expect(sent[2]).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default' });
    gemini = [say('Free again')];
    expect(await chat()).toContain('Free again');
    await as(pg, server, 'update settings set daily_claude_requests = 9');
    claude = [claudeSays('No leads to follow up.')];
    await (await import('../api/agents.js')).POST(post({ agent_id: 'sales', client_id: null }));
    await settle();
    expect((await as(pg, server, "select result from agent_jobs where agent_id = 'sales'"))[0].result).toBe('No leads to follow up.');
    await as(pg, server, 'update settings set daily_claude_requests = 4');
    claude = [claudeUses('get_agency_overview', {})]; // the last one allowed, so the chat stops here
    expect(await chat()).toContain('Claude limit for today');
    await as(pg, server, 'update settings set daily_claude_requests = 9');
    vi.unstubAllEnvs();
    gemini = [say('No key')];
    expect(await chat()).toContain('No key');
    await as(pg, server, 'update settings set daily_claude_requests = 0');
  });

  it('explains a used-up day and a refused answer', async () => {
    const { POST } = await import('../api/jarvis.js');
    const chat = async () => (await POST(post({ conversation_id: null, message: 'Hi' }))).text();
    gemini = [() => new Response('{"error":{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}', { status: 429 })];
    expect(await chat()).toContain('free AI requests are used up');
    gemini = [answer([], 'SAFETY')];
    expect(await chat()).toContain('declined');
    gemini = [use('run_agent', { agent_id: 'nobody' }), say('Sorry')];
    expect(await chat()).toContain('Sorry');
    expect(JSON.stringify(sent.at(-1).contents)).toContain('The input is not valid');
  });

  it('stops at the daily limit, and respects a switched-off agent', async () => {
    const { POST } = await import('../api/jarvis.js');
    await as(pg, server, 'update settings set daily_ai_requests = 0');
    expect((await POST(post({ conversation_id: null, message: 'Hi' }))).status).toBe(429);
    await as(pg, server, 'update settings set daily_ai_requests = 450');
    await as(pg, server, "update agent_settings set enabled = false where agent_id = 'web'");
    const res = await (await import('../api/agents.js')).POST(post({ agent_id: 'web', client_id: clientId }));
    expect([res.status, (await res.json()).error]).toEqual([409, 'Spider-Man is switched off. Turn it on in AI team.']);
  });

  it('connects Google once per sign-in, stores the token encrypted, and syncs', async () => {
    const start = await (await import('../api/google-start.js')).POST(post({}));
    const cookie = start.headers.get('set-cookie')!.split(';')[0];
    expect(start.headers.get('set-cookie')).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    const state = new URL((await start.json()).url).searchParams.get('state')!;
    const { GET } = await import('../api/google-callback.js');
    const back = (c: string) => GET(new Request(`https://app.test/api/google-callback?code=abc&state=${state}`, { headers: { cookie: c } }));
    google = (url, body) => {
      if (url.includes('/token')) return body.grant_type === 'refresh_token' ? { access_token: 'at' } : { access_token: 'at', refresh_token: 'super-secret', scope: 's', id_token: `x.${Buffer.from('{"email":"me@x.com"}').toString('base64url')}.y` };
      if (url.includes('searchAnalytics')) return { rows: body.dimensions.join() === 'date' ? [{ keys: [daysAgo(3)], clicks: 7, impressions: 90, ctr: 0.077, position: 8.2 }] : [] };
      throw new Error(url);
    };
    expect((await back('google_state=wrong')).headers.get('location')).toContain('google=expired');
    expect((await back(cookie)).headers.get('location')).toContain('google=connected');
    expect((await back(cookie)).headers.get('location')).toContain('google=expired');
    const [secret] = await as(pg, server, 'select * from connection_secrets');
    expect(secret.ciphertext).not.toContain('super-secret');

    const { POST } = await import('../api/sources.js');
    const linked = await POST(post({ action: 'link', client_id: clientId, connection_id: secret.connection_id, source: 'gsc', external_id: 'sc-domain:acme.test', external_name: 'acme.test' }));
    expect(await linked.json()).toEqual({ ok: true });
    expect(await as(pg, server, "select value from metric_daily where metric = 'clicks'")).toEqual([{ value: '7' }]);

    google = () => new Response('{"error":"invalid_grant"}', { status: 400 });
    const [src] = await as(pg, server, 'select id from client_sources');
    expect(await (await POST(post({ action: 'sync', source_id: src.id }))).json()).toMatchObject({ ok: false });
    expect((await as(pg, server, 'select status from connections'))[0].status).toBe('needs_reconnect');
  });

  it('works without any AI, and says so', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const jarvis = await (await import('../api/jarvis.js')).POST(post({ conversation_id: null, message: 'Hi' }));
    expect([jarvis.status, (await jarvis.json()).error]).toEqual([503, 'The AI team is switched off, because no AI is connected yet.']);
    expect((await (await import('../api/agents.js')).POST(post({ agent_id: 'seo', client_id: clientId }))).status).toBe(503);
    expect((await (await import('../api/data.js')).POST(post({ op: 'list', table: 'clients' }))).status).toBe(200);
    const daily = await (await import('../api/cron.js')).GET(new Request('https://app.test/api/cron', { headers: { Authorization: 'Bearer cron-secret' } }));
    expect(await daily.json()).toEqual({ synced: 1, queued: 0 });
    expect((await (await (await import('../api/session.js')).GET(new Request('https://app.test/'))).json())).toMatchObject({ missing: [], ai: false });
    vi.unstubAllEnvs();
  });

  it('works on a pasted Gemini key, and does the open tasks here', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const sources = async (body: object, cookie?: string) => { const r = await (await import('../api/sources.js')).POST(post(body, cookie)); return { status: r.status, body: await r.json() }; };
    const agents = async (body: object) => { const r = await (await import('../api/agents.js')).POST(post(body)); return { status: r.status, body: await r.json() }; };
    const ai = async () => (await (await (await import('../api/session.js')).GET(new Request('https://app.test/', { headers: { cookie: signedIn } }))).json()).ai;
    expect((await sources({ action: 'gemini_key', key: PASTED }, 'none')).status).toBe(401);
    expect((await sources({ action: 'gemini_key', key: 'short key' })).body.error).toContain('does not look like');
    expect((await sources({ action: 'gemini_key', key: 'x'.repeat(39) })).body.error).toContain('did not accept');
    expect([await ai(), (await agents({ start_tasks: true })).status]).toEqual([false, 409]);

    await as(pg, server, "update settings set working_app = 'claude'");
    expect((await sources({ action: 'gemini_key', key: PASTED })).status).toBe(200);
    expect((await as(pg, server, 'select working_app from settings'))[0].working_app).toBe('gemini'); // work no longer goes to Claude
    expect(await ai()).toBe(true);
    const everything = JSON.stringify([await as(pg, server, 'select * from ai_keys'), await as(pg, server, 'select * from audit_log')]);
    expect(everything).not.toContain(PASTED);
    expect((await (await import('../api/data.js')).POST(post({ op: 'list', table: 'ai_keys' }))).status).toBe(403);
    await expect(as(pg, { role: 'anon' }, 'select * from ai_keys')).rejects.toThrow(/permission denied/);

    await as(pg, server, 'delete from tasks');
    await as(pg, server, "insert into tasks (title, agent_id, client_id, status) values ('Check titles', 'seo', $1, 'open'), ('No client', 'seo', null, 'open'), ('Mine', null, null, 'open'), ('Old', 'sales', null, 'done')", [clientId]);
    gemini = [say('Titles checked.')];
    const first = await agents({ start_tasks: true });
    expect(first.body).toEqual({ started: 1, skipped: [{ title: 'No client', reason: expect.stringContaining('Choose a client') }] });
    expect((await agents({ start_tasks: true })).body.started).toBe(0);
    await settle();
    const stages = async () => Object.fromEntries((await as(pg, server, 'select title, status from tasks')).map((t) => [t.title, t.status]));
    expect(await stages()).toEqual({ 'Check titles': 'review', 'No client': 'open', Mine: 'open', Old: 'done' });
    expect(JSON.stringify(sent[0].contents)).toContain('Check titles');

    // Run on one task, also when it is In progress with nobody on it. Pressing it twice starts it once.
    const [{ id: one }] = await as(pg, server, "insert into tasks (title, agent_id, status) values ('Texas leads', 'sales', 'in_progress') returning id");
    gemini = [say('Leads found.')];
    expect((await Promise.all([agents({ task_id: one }), agents({ task_id: one })])).map((r) => r.status).sort()).toEqual([200, 409]);
    await settle();
    expect((await stages())['Texas leads']).toBe('review');
    expect((await agents({ task_id: one })).body.error).toContain('back to To do');
    const [{ id: mine }] = await as(pg, server, "select id from tasks where title = 'Mine'");
    expect((await agents({ task_id: mine })).status).toBe(400);

    // A run that fails puts its task back.
    await as(pg, server, "delete from tasks where title = 'No client'");
    await as(pg, server, "update tasks set status = 'open' where title = 'Check titles'");
    gemini = [answer([], 'SAFETY')];
    expect((await agents({ start_tasks: true })).body.started).toBe(1);
    await settle();
    expect((await stages())['Check titles']).toBe('open');

    expect((await sources({ action: 'remove_gemini_key' })).status).toBe(200);
    expect(await ai()).toBe(false);
    await as(pg, server, 'delete from tasks');
    vi.unstubAllEnvs();
  });

  it('runs the daily schedule', async () => {
    await as(pg, server, "update agent_settings set schedule = case when agent_id = 'jarvis' then 'daily' else 'off' end");
    gemini = [say('All quiet today.')];
    const res = await (await import('../api/cron.js')).GET(new Request('https://app.test/api/cron', { headers: { Authorization: 'Bearer cron-secret' } }));
    expect(await res.json()).toEqual({ synced: 1, queued: 1 });
    await settle();
    expect((await as(pg, server, "select result from agent_jobs where agent_id = 'jarvis'"))[0].result).toBe('All quiet today.');
  });
});

describe('scorecards, insights and starter tasks', () => {
  const task = (o: object) => ({ agent_id: 'google_ads', client_id: 'c', status: 'open', due_date: null, ...o });
  const draft = (status: string, decided_at: string | null = '2026-12-20T10:00:00Z') => ({ agent_id: 'google_ads', client_id: 'c', status, decided_at });
  const goal = (source: string, current: number | null) => ({ client_id: 'c', source, metric: 'conversions', target: 100, current });
  const card = (d: Partial<Parameters<typeof scorecard>[1]>) => scorecard(agentById('google_ads')!, { goals: [], tasks: [], drafts: [], ...d }, '2026-12-28', '2026-11-28T00:00:00Z');

  it('weighs goals 60, on time 20 and approved 20', () => {
    const c = card({
      goals: [goal('google_ads', 50), goal('gsc', 1)],
      tasks: [task({ status: 'done', due_date: '2026-12-10', done_at: '2026-12-09T08:00:00Z' }), task({ due_date: '2026-12-01' }), task({ agent_id: 'seo', due_date: '2026-12-01' })],
      drafts: [draft('applied'), draft('approved'), draft('approved'), draft('rejected'), draft('pending', null), draft('rejected', '2026-01-01T00:00:00Z')],
    });
    expect(c).toMatchObject({ score: 55, onTarget: 0, openTasks: 1, overdue: 1, onTime: 0.5, approved: 0.75, waiting: 1, decided: 4 });
  });
  it('gives no score without data, and leaves out missing parts', () => {
    expect(card({}).score).toBeNull();
    expect(card({ goals: [goal('google_ads', null)], tasks: [task({})] }).score).toBeNull();
    expect(card({ drafts: [draft('approved')] }).score).toBe(100);
  });
  it('lists what a client needs, most urgent first', () => {
    const client = { id: 'c', name: 'X', brief: '' } as any;
    const found = clientInsights({ client, tasks: [task({ title: 'Audit', due_date: '2026-12-01' })] as any, goals: [], sources: [], waiting: 2, today: '2026-12-28' });
    expect(found.map((i) => i.title)).toEqual(['1 task overdue', '2 drafts waiting for you', 'No client brief', 'No data connected']);
  });
  it('gives starter tasks to the agents whose service was bought', () => {
    const rows = starterTasks('c', ['seo'], (n) => `day ${n}`);
    expect(new Set(rows.map((r) => r.agent_id))).toEqual(new Set([null, 'seo']));
    expect(rows.every((r) => r.client_id === 'c' && r.due_date)).toBe(true);
  });
});
