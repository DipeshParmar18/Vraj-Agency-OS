import type { PGlite } from '@electric-sql/pglite';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adminDb } from '../server/http.js';
import { startSession } from '../server/session.js';
import { DELETE, GET, POST } from '../api/connect.js';
import { as, createDb, SECRET_KEY, supabaseFetch } from './fake-supabase.js';

const server = { role: 'service_role' } as const;
const APP = 'https://app.test', BACK = 'https://claude.ai/api/mcp/auth_callback';
const verifier = 'v'.repeat(50), code_challenge = createHash('sha256').update(verifier).digest('base64url');
const fires: Request[] = [];
let fireStatus = 200;
let pg: PGlite, cookie = '', clientId = '';
const city = [{ lat: '29.7', lon: '-95.3', display_name: 'Houston, Texas', boundingbox: ['29.5', '30', '-95.6', '-95'] }];

const route = (r: Request) => ({ GET, POST, DELETE })[r.method as 'GET']!(r);
const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') => {
  const r = await route(new Request(APP + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }));
  return { status: r.status, headers: r.headers, body: await r.json() as any };
};

beforeAll(async () => {
  pg = await createDb();
  Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SECRET_KEY: SECRET_KEY, APP_URL: APP });
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const req = new Request(input, init), url = new URL(req.url);
    if (url.host === 'db.test') return supabaseFetch(pg, req);
    if (url.host === 'app.test') return route(req);
    if (url.host === 'api.anthropic.com') { fires.push(req); return fireStatus === 200 ? Response.json({ type: 'routine_fire', claude_code_session_url: 'https://claude.ai/code/session_1' }) : Response.json({}, { status: fireStatus }); }
    if (url.host.includes('nominatim')) return Response.json(city);
    if (url.host.includes('overpass')) return Response.json({ elements: [1, 2].map((id) => ({ type: 'node', id, tags: { name: `Roofing ${id}`, phone: `+1 ${id}` } })) });
    throw new Error(`unexpected call to ${url.host}`);
  });
  cookie = (await startSession(new Request(APP), adminDb())).split(';')[0];
  clientId = (await as(pg, server, "insert into clients (name, website, brief) values ('Acme', 'https://acme.test', 'Be brief') returning id"))[0].id;
});

const register = async () => (await call('/oauth/register', { client_name: 'Claude', redirect_uris: [BACK] })).body.client_id as string;
const request = (client_id: string, more = {}) => ({ client_id, redirect_uri: BACK, response_type: 'code', state: 's1', code_challenge, code_challenge_method: 'S256', resource: `${APP}/mcp`, ...more });
const swap = (fields: Record<string, string>) => call('/oauth/token', new URLSearchParams(fields).toString());
async function signIn() {
  const client_id = await register();
  const { body } = await call('/api/connect', request(client_id), { cookie });
  const code = new URL(body.url).searchParams.get('code')!;
  return { client_id, code, exchange: { grant_type: 'authorization_code', client_id, code, code_verifier: verifier, redirect_uri: BACK } };
}
async function open(access: string) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${APP}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${access}` } } }));
  const use = async (name: string, args: object = {}) => { const r = await client.callTool({ name, arguments: args as Record<string, unknown> }) as any; return { error: Boolean(r.isError), text: r.content[0].text as string }; };
  return { client, use };
}

describe('allowing an AI app', () => {
  it('tells the app where to sign in', async () => {
    const no = await call('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(no.status).toBe(401);
    const info = no.headers.get('www-authenticate')!.match(/resource_metadata="https:\/\/app\.test([^"]+)"/)![1];
    expect((await call(info)).body).toMatchObject({ resource: `${APP}/mcp`, authorization_servers: [APP] });
    expect((await call('/.well-known/oauth-authorization-server')).body).toMatchObject({ issuer: APP, code_challenge_methods_supported: ['S256'], authorization_endpoint: `${APP}/allow` });
    // The same pages, addressed the way Vercel may pass them on.
    expect((await call('/api/connect?part=server')).body.issuer).toBe(APP);
    expect((await call('/api/connect?part=mcp', {})).status).toBe(401);
  });

  it('needs the owner, and hands codes only to known apps', async () => {
    for (const bad of ['https://evil.test/cb', 'https://claude.ai.evil.test/api/mcp/auth_callback', 'http://127.0.0.1.evil.test/callback', 'http://192.168.1.5/callback', 'http://127.0.0.1:80@evil.test/callback', 'https://antigravity.google/oauth-callback?x=1']) expect((await call('/oauth/register', { redirect_uris: [bad] })).body.error).toBe('invalid_redirect_uri');
    const id = await register();
    expect((await call('/api/connect', request(id))).status).toBe(401);
    for (const more of [{ redirect_uri: 'https://evil.test/cb' }, { redirect_uri: 'https://chatgpt.com/connector/oauth/abc' }, { client_id: `${id}x` }, { client_id: 'x' }, { resource: 'https://other.test/mcp' }, { code_challenge_method: 'plain' }]) expect((await call('/api/connect', request(id, more), { cookie })).status, JSON.stringify(more)).toBe(400);
    expect(await as(pg, server, 'select id from app_links')).toEqual([]);
  });

  it('connects ChatGPT on a computer, whatever its port, and Google Antigravity', async () => {
    const connect = async (registered: string[], redirect_uri: string) => {
      const { body: { client_id } } = await call('/oauth/register', { redirect_uris: registered });
      const allowed = await call('/api/connect', request(client_id, { redirect_uri }), { cookie });
      if (allowed.status !== 200) return allowed.status;
      const back = new URL(allowed.body.url);
      expect(back.href.startsWith(redirect_uri)).toBe(true);
      return (await swap({ grant_type: 'authorization_code', client_id, code: back.searchParams.get('code')!, code_verifier: verifier, redirect_uri })).status;
    };
    expect(await connect(['http://127.0.0.1/callback'], 'http://127.0.0.1:53124/callback')).toBe(200);
    expect(await connect(['http://127.0.0.1:1111/callback/abc'], 'http://127.0.0.1:2222/callback/abc')).toBe(200);
    expect(await connect(['http://127.0.0.1:1111/callback/abc'], 'http://127.0.0.1:1111/callback/other')).toBe(400);
    expect(await connect(['https://antigravity.google/oauth-callback', 'https://unknown.test/cb'], 'https://antigravity.google/oauth-callback')).toBe(200);
    expect(await connect(['https://antigravity.google/oauth-callback', 'https://unknown.test/cb'], 'https://unknown.test/cb')).toBe(400);
    expect((await as(pg, server, 'select name from app_links order by created_at')).map((a) => a.name)).toEqual(['App on your computer', 'App on your computer', 'Google Antigravity']);
    await as(pg, server, 'delete from app_links');
  });

  it('gives keys once, renews them once, and stops when disconnected', async () => {
    const { client_id, exchange } = await signIn();
    for (const wrong of [{ code_verifier: 'w'.repeat(50) }, { redirect_uri: 'https://claude.com/api/mcp/auth_callback' }, { client_id: 'other' }]) expect((await swap({ ...exchange, ...wrong })).body.error).toBe('invalid_grant');
    const first = await swap(exchange);
    expect(first.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    expect((await swap(exchange)).body.error).toBe('invalid_grant');
    const renew = { grant_type: 'refresh_token', client_id, refresh_token: first.body.refresh_token };
    const second = await swap(renew);
    expect((await swap(renew)).body.error).toBe('invalid_grant');
    await expect(open(first.body.access_token)).rejects.toThrow();
    expect((await (await open(second.body.access_token)).client.listTools()).tools.length).toBeGreaterThan(10);

    const saved = JSON.stringify(await as(pg, server, 'select * from app_links'));
    for (const secret of [exchange.code, second.body.access_token, second.body.refresh_token]) expect(saved).not.toContain(secret);
    expect((await call('/api/connect')).status).toBe(401);
    const { apps } = (await call('/api/connect', undefined, { cookie })).body;
    expect(apps).toMatchObject([{ name: 'Claude' }]);
    expect(JSON.stringify(apps)).not.toContain('hash');

    await as(pg, server, "update app_links set access_until = now() - interval '1 second'");
    await expect(open(second.body.access_token)).rejects.toThrow();
    await as(pg, server, "update app_links set access_until = now() + interval '1 hour'");
    expect((await call('/api/connect', { id: apps[0].id }, {}, 'DELETE')).status).toBe(401);
    expect((await call('/api/connect', { id: apps[0].id }, { cookie }, 'DELETE')).status).toBe(200);
    await expect(open(second.body.access_token)).rejects.toThrow();
    expect((await swap({ ...renew, refresh_token: second.body.refresh_token })).body.error).toBe('invalid_grant');
  });
});

describe('working through an AI app', () => {
  let use: Awaited<ReturnType<typeof open>>['use'], client: Client;
  beforeAll(async () => { ({ use, client } = await open((await swap((await signIn()).exchange)).body.access_token)); });
  const start = async (args: object) => { const r = await use('start_work', args); return { ...r, id: r.text.match(/^work_id: (\S+)/)?.[1] ?? '' }; };

  it('offers no way to approve, start paid runs or switch agents', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['list_tasks', 'start_work', 'finish_work', 'find_businesses', 'save_draft', 'get_client', 'check_website']));
    for (const n of ['run_agent', 'set_agent', 'update_task']) expect(names).not.toContain(n);
    expect(new Set(names).size).toBe(names.length);
    expect(client.getInstructions()).toContain('start_work');
  });

  it('does a lead task as Scarlet, from the task list to Review', async () => {
    await as(pg, server, "insert into agent_skills (agent_id, title, content) values ('sales', 'Method', 'Call first')");
    const [{ id }] = await as(pg, server, "insert into tasks (title, details, agent_id) values ('Find roofing leads in Texas', '', 'sales') returning id");
    expect(JSON.parse((await use('list_tasks')).text).open).toMatchObject([{ task_id: id, for: 'Scarlet Witch' }]);
    const work = await start({ task_id: id });
    expect(work.text).toContain('Find roofing leads in Texas');
    expect(work.text).toContain('Call first');
    expect(work.text).toContain('search its largest cities');
    const status = async () => (await as(pg, server, 'select status from tasks where id = $1', [id]))[0].status;
    expect(await status()).toBe('in_progress');

    const found = await use('find_businesses', { work_id: work.id, type: 'Roofing', city: 'Houston, Texas' });
    expect(found.text).toContain('Roofing 1');
    expect(found.text).not.toContain('+1 1');
    const added = await Promise.all(['node/1', 'node/2'].map((business_id) => use('add_found_lead', { work_id: work.id, business_id, interest: 'SEO' })));
    expect(added.map((a) => JSON.parse(a.text).saved)).toEqual([true, true]);
    const lead_id = JSON.parse(added[0].text).lead_id;
    expect((await use('score_lead', { work_id: work.id, lead_id, need: 2, pay: 2, reach: 2, fit: 2, timing: 1, reason: 'No website' })).text).toContain('"saved":true');
    const draft = { work_id: work.id, title: 'First message', summary: 's', content: 'Hello', category: 'Message', impact: 3, effort: 1 };
    expect((await use('save_draft', draft)).error).toBe(true); // a sales draft needs its lead
    expect((await use('save_draft', { ...draft, lead_id })).error).toBe(false);
    expect((await use('read_web_page', { work_id: work.id, url: 'https://acme.test' })).text).toContain('does not use this tool');

    for (let i = 0; i < 4; i++) expect((await use('find_businesses', { work_id: work.id, type: 'Roofing', city: 'Dallas' })).error).toBe(false);
    expect((await use('find_businesses', { work_id: work.id, type: 'Roofing', city: 'Austin' })).text).toContain('enough searches');

    expect((await use('finish_work', { work_id: work.id, summary: 'Two leads saved.', completed: true })).text).toContain('Review');
    expect(await status()).toBe('review');
    expect(await as(pg, server, 'select agent_id, status, result from agent_jobs')).toEqual([{ agent_id: 'sales', status: 'done', result: 'Two leads saved.' }]);
    expect((await as(pg, server, 'select status, lead_id from work_items'))).toEqual([{ status: 'pending', lead_id }]);
    expect((await use('save_draft', { ...draft, lead_id })).text).toContain('not open');
    expect((await use('finish_work', { work_id: work.id, summary: 'Again again.', completed: true })).error).toBe(true);
  });

  it('saves leads from the web with their source, once each, and shows them with the task', async () => {
    const [{ id }] = await as(pg, server, "insert into tasks (title, agent_id) values ('Find 3 roofers', 'sales') returning id");
    const work = await start({ task_id: id });
    expect(work.text).toContain('save_web_leads');
    const save = (leads: object[]) => use('save_web_leads', { work_id: work.id, leads });
    const one = { company: 'Lone Star Roofing & Co', source_url: 'https://lonestar.test/contact', website: 'lonestar.test', phone: '(817) 555-0117', city: 'Fort Worth', interest: 'SEO', seen: 'No enquiry form', score: { need: 2, pay: 2, reach: 1, fit: 2, timing: 0, reason: 'Five offices' } };
    const first = JSON.parse((await save([one, { ...one, company: 'Lone Star Roofing and Co', website: '', phone: '' }, { company: 'Ghost Roofing', source_url: 'https://list.test/', interest: 'SEO' }, { company: 'Site Only Roofing', source_url: 'https://siteonly.test/', website: 'https://siteonly.test/', interest: 'Website', score: { need: 2, pay: 0, reach: 2, fit: 2, timing: 0, reason: 'x' } }])).text);
    expect(first.saved.map((l: any) => [l.company, l.score])).toEqual([['Lone Star Roofing & Co', 80], ['Site Only Roofing', 45]]); // no contact, so no points for reach
    expect(first.skipped.map((l: any) => l.company)).toEqual(['Lone Star Roofing and Co', 'Ghost Roofing']);
    // The same phone or website is the same business, whatever its name.
    const again = JSON.parse((await save([{ ...one, company: 'LSR', website: '', phone: '+1 817-555-0117' }, { ...one, company: 'LS Roofers', website: 'https://www.lonestar.test/austin', phone: '' }])).text);
    expect(again.saved).toEqual([]);
    expect((await save([{ ...one, source_url: 'javascript:alert(1)' }])).error).toBe(true);
    expect((await save([{ company: 'No Source', interest: 'SEO', phone: '1' }])).error).toBe(true);
    expect(await as(pg, server, "select city, source_url, website, notes from leads where task_id = $1 and company like 'Lone%'", [id])).toEqual([{ city: 'Fort Worth', source_url: one.source_url, website: 'https://lonestar.test/', notes: expect.stringContaining('Seen: No enquiry form') }]);

    const many = (from: number) => Array.from({ length: 25 }, (_, i) => ({ company: `Bulk ${from + i}`, source_url: 'https://list.test/', phone: `555 000 ${1000 + from + i}`, interest: 'SEO' }));
    for (const from of [0, 25, 50]) expect((await save(many(from))).error).toBe(false);
    expect((await save(many(75))).text).toContain('100 leads at most');
    expect(await as(pg, server, 'select count(*)::int as n from leads where task_id = $1', [id])).toEqual([{ n: 77 }]);

    await use('finish_work', { work_id: work.id, summary: 'Saved 77 roofers.', completed: true });
    expect(await as(pg, server, 'select result from agent_jobs where task_id = $1', [id])).toEqual([{ result: 'Saved 77 roofers.' }]);
    await as(pg, server, 'delete from tasks where id = $1', [id]);
    expect(await as(pg, server, "select count(*)::int as n from leads where company like 'Bulk%'")).toEqual([{ n: 75 }]); // the leads stay
  });

  it('keeps client work on its client, and respects the owner', async () => {
    expect((await start({ agent_id: 'seo', instruction: 'Titles' })).text).toContain('which client');
    const work = await start({ agent_id: 'seo', client_id: clientId, instruction: 'Titles' });
    expect((await use('get_client', { client_id: clientId })).text).toContain('Be brief');
    expect((await use('read_web_page', { work_id: work.id, url: 'https://evil.test/' })).error).toBe(true);
    expect((await use('list_leads', { work_id: work.id })).text).toContain('does not use this tool');
    await use('save_draft', { work_id: work.id, title: 'New title', summary: 's', content: 'c', category: 'Title', impact: 3, effort: 1 });
    expect(await as(pg, server, "select client_id, status from work_items where agent_id = 'seo'")).toEqual([{ client_id: clientId, status: 'pending' }]);

    await as(pg, server, "update agent_settings set enabled = false where agent_id = 'web'");
    expect((await start({ agent_id: 'web', client_id: clientId, instruction: 'x' })).text).toContain('switched off');
    const [mine] = await as(pg, server, "insert into tasks (title) values ('Call the bank') returning id");
    expect((await start({ task_id: mine.id })).text).toContain('for the owner');

    // The owner closed the task while the work was going on.
    const [t] = await as(pg, server, "insert into tasks (title, agent_id) values ('More leads', 'sales') returning id");
    const more = await start({ task_id: t.id });
    await as(pg, server, "update tasks set status = 'done' where id = $1", [t.id]);
    await use('finish_work', { work_id: more.id, summary: 'Finished it.', completed: true });
    expect((await as(pg, server, 'select status from tasks where id = $1', [t.id]))[0].status).toBe('done');
  });

  it('starts work only in the app that the owner chose', async () => {
    const connect = async (back: string) => {
      const { client_id } = (await call('/oauth/register', { redirect_uris: [back] })).body;
      const { url } = (await call('/api/connect', request(client_id, { redirect_uri: back }), { cookie })).body;
      return (await open((await swap({ grant_type: 'authorization_code', client_id, code: new URL(url).searchParams.get('code')!, code_verifier: verifier, redirect_uri: back })).body.access_token)).use;
    };
    const working = async () => (await call('/api/connect', undefined, { cookie })).body.working;
    const choose = (app: string) => as(pg, server, 'update settings set working_app = $1', [app]);
    const lead = { agent_id: 'sales', instruction: 'Find leads' };
    expect(await working()).toBe('claude');
    const begun = await start(lead);

    const chatgpt = await connect('http://127.0.0.1:5000/callback');
    expect(await working()).toBe('chatgpt'); // nothing was chosen, so the newest works
    expect((await chatgpt('start_work', lead)).error).toBe(false);
    const no = await use('start_work', lead);
    expect(no).toMatchObject({ error: true, text: expect.stringContaining('chose ChatGPT') });
    expect(JSON.parse((await use('list_tasks')).text).note).toContain('ChatGPT');
    expect((await use('finish_work', { work_id: begun.id, summary: 'Started before the switch.', completed: true })).error).toBe(false);

    await choose('claude');
    expect(await working()).toBe('claude');
    expect((await start(lead)).error).toBe(false);
    expect((await chatgpt('start_work', lead)).text).toContain('chose Claude');
    expect(JSON.parse((await use('list_tasks')).text).note).toBeUndefined();

    await choose('antigravity'); // not connected, so the newest connected app works
    expect(await working()).toBe('chatgpt');
    const antigravity = await connect('https://antigravity.google/oauth-callback');
    expect(await working()).toBe('antigravity');
    expect((await antigravity('start_work', lead)).error).toBe(false);
    await expect(choose('other')).rejects.toThrow();
  });
});

describe('starting Claude from the app', () => {
  const FIRE = 'https://api.anthropic.com/v1/claude_code/routines/trig_01abcDEF/fire', TOKEN = `sk-ant-oat01-${'a1'.repeat(20)}`;
  const post = (path: 'agents' | 'sources', body: object) => import(`../api/${path}.ts`).then(async ({ POST }) => {
    const r = await POST(new Request(`${APP}/api/${path}`, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() as any };
  });
  const add = async (title: string, agent: string | null = 'sales') => (await as(pg, server, 'insert into tasks (title, agent_id) values ($1, $2) returning id', [title, agent]))[0].id as string;
  const taskOf = async (id: string) => (await as(pg, server, 'select status, claude_asked_at, claude_taken, claude_url from tasks where id = $1', [id]))[0];
  let use: Awaited<ReturnType<typeof open>>['use'];
  const startNow = async () => (JSON.parse((await use('list_tasks')).text).start_now as { title: string }[]).map((t) => t.title);

  beforeAll(async () => {
    await as(pg, server, 'delete from tasks'); await as(pg, server, 'delete from app_links');
    await as(pg, server, "update settings set working_app = null");
  });

  it('saves the token only when Claude is connected and accepts it', async () => {
    const save = (more = {}) => post('sources', { action: 'claude_run', url: FIRE, token: TOKEN, ...more });
    expect((await save({ url: 'https://api.anthropic.com.evil.test/v1/claude_code/routines/trig_01abcDEF/fire' })).body.error).toContain('not the Fire URL');
    expect((await save({ token: 'nope' })).body.error).toContain('does not look like');
    expect((await save()).body.error).toContain('Connect Claude first');
    expect(fires.length).toBe(0);
    ({ use } = await open((await swap((await signIn()).exchange)).body.access_token));
    fireStatus = 401;
    expect((await save()).body.error).toContain('did not accept');
    expect((await call('/api/connect', undefined, { cookie })).body.claude_starts).toBe(false);
    fireStatus = 200;
    expect((await save()).status).toBe(200);
    expect(fires.at(-1)!.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect((await call('/api/connect', undefined, { cookie })).body).toMatchObject({ working: 'claude', claude_starts: true });
    expect(JSON.stringify([await as(pg, server, 'select * from ai_keys'), await as(pg, server, 'select * from audit_log')])).not.toContain(TOKEN);
  });

  it('starts one run for an assigned task, and only one run takes it', async () => {
    const before = fires.length, id = await add('Roofing leads');
    expect((await Promise.all([post('agents', { task_id: id }), post('agents', { task_id: id })])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect(fires.length).toBe(before + 1);
    expect(await fires.at(-1)!.text()).toBe(''); // nothing about the agency is sent
    expect(await taskOf(id)).toMatchObject({ status: 'in_progress', claude_taken: false, claude_url: 'https://claude.ai/code/session_1' });
    expect(await startNow()).toEqual(['Roofing leads']);

    const runs = await Promise.all([use('start_work', { task_id: id }), use('start_work', { task_id: id })]);
    expect(runs.map((r) => r.error).sort()).toEqual([false, true]);
    expect(await startNow()).toEqual([]);
    const work_id = runs.find((r) => !r.error)!.text.match(/^work_id: (\S+)/)![1];
    await use('finish_work', { work_id, summary: 'Stopped, no city given.', completed: false });
    expect(await taskOf(id)).toMatchObject({ status: 'in_progress', claude_asked_at: null, claude_taken: false });
    expect((await post('agents', { task_id: id })).status).toBe(200); // so it can be started again
    await as(pg, server, "update tasks set status = 'done' where id = $1", [id]);
    expect((await taskOf(id)).claude_asked_at).toBeNull();
  });

  it('puts the task back when Claude cannot start, and lets a stuck one start again', async () => {
    const id = await add('More leads');
    fireStatus = 429;
    expect((await post('agents', { task_id: id })).body.error).toContain('at its limit');
    expect(await taskOf(id)).toMatchObject({ status: 'open', claude_asked_at: null });
    fireStatus = 200;
    expect((await post('agents', { task_id: id })).status).toBe(200);
    expect((await post('agents', { task_id: id })).status).toBe(409);
    await as(pg, server, "update tasks set claude_asked_at = now() - interval '61 minutes', claude_taken = true where id = $1", [id]);
    expect((await post('agents', { task_id: id })).status).toBe(200);
    expect(await startNow()).toEqual(['More leads']);
  });

  it('starts all waiting tasks with one run, and says which could not start', async () => {
    await as(pg, server, 'delete from tasks');
    await add('A'); await add('B'); await add('No client', 'seo'); await add('Mine', null);
    const before = fires.length, { body } = await post('agents', { start_tasks: true });
    expect(body).toEqual({ started: 2, skipped: [{ title: 'No client', reason: expect.stringContaining('Choose a client') }] });
    expect(fires.length).toBe(before + 1);
    expect(await startNow()).toEqual(['A', 'B']);
    expect((await post('sources', { action: 'remove_claude_run' })).status).toBe(200);
    expect((await call('/api/connect', undefined, { cookie })).body.claude_starts).toBe(false);
  });
});
