import type { PGlite } from '@electric-sql/pglite';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientHealth } from '../shared/health.js';
import { compare, daysAgo } from '../shared/metrics.js';
import { env } from '../server/env.js';
import { assertPublicKey, PUBLIC_SUPABASE } from '../server/supabase-env.js';
import { decrypt, encrypt } from '../server/crypto.js';
import { clarityTotals } from '../server/clarity.js';
import { assertAllowedUrl, isPublicIp, summarizeHtml } from '../server/web-page.js';
import { as, createDb, OWNER, SECRET_KEY, STRANGER, supabaseFetch, token } from './fake-supabase.js';

// Background work is collected so a test can wait for it.
const background: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));

let pg: PGlite;
const server = { role: 'service_role' } as const;
let claude: ((body: any) => object[])[] = [];
let sent: any[] = [];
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
const say = (text: string) => () => sse([{ type: 'text', text }], 'end_turn');
const use = (name: string, input: object) => () => sse([{ type: 'tool_use', id: `t_${name}`, name, input }], 'tool_use');

beforeAll(async () => {
  pg = await createDb();
  Object.assign(process.env, {
    SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'public', SUPABASE_SECRET_KEY: SECRET_KEY, ANTHROPIC_API_KEY: 'k',
    APP_URL: 'https://app.test', CRON_SECRET: 'cron-secret', ENCRYPTION_KEY: randomBytes(32).toString('base64'), GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
  });
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.host === 'db.test') return supabaseFetch(pg, req);
    if (url.host === 'app.test') return (await import('../api/worker.js')).POST(req);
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
});
beforeEach(() => { claude = []; sent = []; });
afterEach(async () => { while (background.length) await background.shift(); });

const post = (body: unknown, auth = token(OWNER)) => new Request('https://app.test/api/x', { method: 'POST', headers: { Authorization: `Bearer ${auth}` }, body: JSON.stringify(body) });
const settle = async () => { while (background.length) await background.shift(); };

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
  it('refuses everyone but the owner', async () => {
    for (const name of ['jarvis', 'agents', 'sources', 'google-start']) {
      const { POST } = await import(`../api/${name}.ts`);
      expect((await POST(new Request('https://app.test/', { method: 'POST', body: '{}' }))).status, name).toBe(401);
      expect((await POST(post({}, token(STRANGER)))).status, name).toBe(403);
    }
    const bare = (auth: string) => new Request('https://app.test/', { headers: { Authorization: auth } });
    expect((await (await import('../api/cron.js')).GET(bare('Bearer wrong'))).status).toBe(401);
    expect((await (await import('../api/worker.js')).POST(bare(''))).status).toBe(401);
  });
});

describe('agents', () => {
  let clientId: string;
  beforeAll(async () => { clientId = (await as(pg, server, "insert into clients (name, website, services, brief) values ('Acme', 'https://acme.test', '{seo}', 'Be brief') returning id"))[0].id; });

  it('runs a job from start to a draft waiting for approval', async () => {
    const { POST } = await import('../api/agents.js');
    claude = [use('get_client', {}), use('save_draft', { title: 'New title', summary: 's', content: 'c', category: 'Title', impact: 4, effort: 1 }), say('Drafted one title.')];
    expect((await POST(post({ agent_id: 'seo', client_id: clientId, instruction: 'Find quick wins' }))).status).toBe(200);
    await settle();
    const [job] = await as(pg, server, "select * from agent_jobs where agent_id = 'seo'");
    expect(job).toMatchObject({ status: 'done', result: 'Drafted one title.', error: '' });
    expect((await as(pg, server, 'select * from work_items'))[0]).toMatchObject({ title: 'New title', status: 'pending', client_id: clientId, job_id: job.id });
    expect(sent[0]).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default' });
    expect(JSON.stringify(sent[1].messages)).toContain('Be brief');
    expect(Number((await as(pg, server, 'select ai_spend_this_month() as s'))[0].s)).toBeCloseTo(3 * 0.008, 5);
  });

  it('sends a draft back with feedback', async () => {
    const { POST } = await import('../api/agents.js');
    const [item] = await as(pg, server, 'select id from work_items');
    claude = [say('Revised.')];
    expect((await POST(post({ revise: item.id, feedback: 'Make it shorter' }))).status).toBe(200);
    await settle();
    expect(JSON.stringify(sent[0].messages)).toContain('Make it shorter');
    expect((await as(pg, server, 'select status, feedback from work_items'))[0]).toEqual({ status: 'rejected', feedback: 'Make it shorter' });
  });

  it('lets Jarvis chat and start an agent', async () => {
    const { POST } = await import('../api/jarvis.js');
    claude = [use('run_agent', { agent_id: 'seo', client_id: clientId, instruction: 'Check titles' }), say('I started the SEO agent.'), say('Nothing to do.')];
    const res = await POST(post({ conversation_id: null, message: 'Start SEO' }));
    const body = await res.text();
    await settle();
    expect(body).toContain('I started the SEO agent.');
    expect(body).toContain('"type":"done"');
    expect((await as(pg, server, 'select role, content from messages order by created_at')).map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(await as(pg, server, "select id from agent_jobs where trigger = 'jarvis' and status = 'done'")).toHaveLength(1);
  });

  it('stops at the monthly budget, and respects a switched-off agent', async () => {
    const { POST } = await import('../api/jarvis.js');
    await as(pg, server, 'update settings set monthly_ai_budget_usd = 0');
    expect((await POST(post({ conversation_id: null, message: 'Hi' }))).status).toBe(402);
    await as(pg, server, 'update settings set monthly_ai_budget_usd = 50');
    await as(pg, server, "update agent_settings set enabled = false where agent_id = 'web'");
    expect((await (await import('../api/agents.js')).POST(post({ agent_id: 'web', client_id: clientId }))).status).toBe(409);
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

  it('runs the daily schedule', async () => {
    await as(pg, server, "update agent_settings set schedule = case when agent_id = 'jarvis' then 'daily' else 'off' end");
    claude = [say('All quiet today.')];
    const res = await (await import('../api/cron.js')).GET(new Request('https://app.test/api/cron', { headers: { Authorization: 'Bearer cron-secret' } }));
    expect(await res.json()).toEqual({ synced: 1, queued: 1 });
    await settle();
    expect((await as(pg, server, "select result from agent_jobs where agent_id = 'jarvis'"))[0].result).toBe('All quiet today.');
  });
});

describe('Supabase settings', () => {
  it('accepts the names Vercel sets, and prefers the VITE_ names', () => {
    expect(env(...PUBLIC_SUPABASE.url)).toBe('https://db.test');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://own.test');
    expect(env(...PUBLIC_SUPABASE.url)).toBe('https://own.test');
    vi.unstubAllEnvs();
  });
  it('refuses to put a secret key in the browser', () => {
    const jwt = (role: string) => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
    expect(() => assertPublicKey('sb_secret_abc')).toThrow(/secret key/);
    expect(() => assertPublicKey(jwt('service_role'))).toThrow(/secret key/);
    for (const ok of ['', 'sb_publishable_abc', jwt('anon')]) expect(assertPublicKey(ok)).toBe(ok);
  });
});
