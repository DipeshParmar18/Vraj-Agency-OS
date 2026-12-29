import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';

// A real Postgres in memory, with just enough of Supabase around it to test
// the actual migrations, the actual security rules and the actual server code.
const MIGRATIONS = new URL('../supabase/migrations/', import.meta.url);
export const STRANGER = '00000000-0000-4000-8000-000000000002';
export const SECRET_KEY = 'test-secret-key';

export async function createDb() {
  const pg = new PGlite({ parsers: { 1082: (day) => day } }); // dates stay plain text, as in Supabase
  await pg.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema extensions;
    create table auth.users (id uuid primary key, email text);
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on all functions in schema auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    insert into auth.users values ('${STRANGER}', 'stranger@example.com');
  `);
  for (const file of readdirSync(MIGRATIONS).sort()) await pg.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8').replace(/create extension[^;]*;/, ''));
  return pg;
}

export type Who = { role: 'anon' | 'service_role' } | { role: 'authenticated'; sub: string; aal?: string };
export function as<T = Record<string, any>>(pg: PGlite, who: Who, sql: string, params: unknown[] = []): Promise<T[]> {
  return pg.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify('sub' in who ? { sub: who.sub, aal: who.aal ?? 'aal1' } : {})]);
    await tx.exec(`set local role ${who.role}`);
    return (await tx.query<T>(sql, params)).rows;
  }) as Promise<T[]>;
}

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const ident = (s: string) => { if (!/^[a-z_]+$/.test(s)) throw new Error(`bad name ${s}`); return `"${s}"`; };
const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
const KEYS: Record<string, string> = { metric_daily: 'client_id,source,date,metric', source_snapshots: 'client_id,source', connection_secrets: 'connection_id' };

/** Answers the subset of the Supabase web API that this app uses. */
export async function supabaseFetch(pg: PGlite, req: Request): Promise<Response> {
  const url = new URL(req.url);
  const bearer = (req.headers.get('authorization') ?? '').replace('Bearer ', '');
  const who: Who = { role: bearer === SECRET_KEY ? 'service_role' : 'anon' };
  const path = url.pathname.replace('/rest/v1/', '');
  const params: unknown[] = [];
  const bind = (v: unknown) => `$${params.push(v !== null && typeof v === 'object' && (!Array.isArray(v) || typeof v[0] === 'object') ? JSON.stringify(v) : v)}`;
  const single = (req.headers.get('accept') ?? '').includes('vnd.pgrst.object');
  try {
    if (path.startsWith('rpc/')) {
      const fn = path.slice(4);
      const args = Object.entries(req.method === 'POST' ? await req.json().catch(() => ({})) as object : {});
      const rows = await as(pg, who, `select * from public.${ident(fn)}(${args.map(([k, v]) => `${ident(k)} => ${bind(v)}`).join()})`, params);
      const scalar = rows.length === 1 && Object.keys(rows[0]).join() === fn;
      return reply(200, scalar ? rows[0][fn] : rows);
    }
    const table = `public.${ident(path)}`;
    const where: string[] = [];
    for (const [k, raw] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
      const [, op, value] = raw.match(/^(\w+)\.([\s\S]*)$/)!;
      if (op === 'is') where.push(`${ident(k)} is ${value === 'null' ? 'null' : 'not null'}`);
      else if (op === 'in') where.push(`${ident(k)}::text in (${value.slice(1, -1).split(',').map((v) => bind(v.replace(/^"|"$/g, ''))).join()})`);
      else where.push(`${ident(k)} ${OPS[op]} ${bind(value)}`);
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : '';
    const columns = (url.searchParams.get('select') ?? '*').split(',').map((c) => (c.trim() === '*' ? '*' : ident(c.trim()))).join();
    const prefer = req.headers.get('prefer') ?? '';
    const returning = prefer.includes('return=representation') ? ` returning ${columns}` : '';
    let sql: string;
    if (req.method === 'GET' || req.method === 'HEAD') {
      const order = url.searchParams.get('order')?.split(',').map((o) => { const [c, d] = o.split('.'); return `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }).join();
      sql = `select ${req.method === 'HEAD' ? 'count(*)::int as n' : columns} from ${table}${filter}${order && req.method === 'GET' ? ` order by ${order}` : ''} limit ${Number(url.searchParams.get('limit') ?? 1000)} offset ${Number(url.searchParams.get('offset') ?? 0)}`;
      if (req.method === 'HEAD') { const [r] = await as(pg, who, sql, params); return new Response(null, { status: 200, headers: { 'Content-Range': `*/${r.n}` } }); }
    } else if (req.method === 'POST') {
      const body = await req.json();
      const rows: Record<string, unknown>[] = Array.isArray(body) ? body : [body];
      const cols = Object.keys(rows[0]);
      sql = `insert into ${table} (${cols.map(ident).join()}) values ${rows.map((r) => `(${cols.map((c) => bind(r[c])).join()})`).join()}`;
      if (prefer.includes('merge-duplicates')) sql += ` on conflict (${KEYS[path]}) do update set ${cols.map((c) => `${ident(c)} = excluded.${ident(c)}`).join()}`;
      sql += returning;
    } else if (req.method === 'PATCH') {
      const body = await req.json();
      const sets = Object.keys(body).map((c) => `${ident(c)} = ${bind(body[c])}`).join();
      sql = `update ${table} set ${sets}${filter}${returning}`;
    } else sql = `delete from ${table}${filter}${returning}`;
    const rows = await as(pg, who, sql, params);
    if (single && rows.length !== 1) return reply(406, { code: 'PGRST116', message: `${rows.length} rows` });
    if (req.method !== 'GET' && !returning) return reply(204, null);
    return reply(200, single ? rows[0] : rows);
  } catch (e) {
    return reply(/permission denied|row-level security/.test(String(e)) ? 403 : 400, { message: (e as Error).message });
  }
}
