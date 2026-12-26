import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, OWNER, STRANGER } from './fake-supabase.js';

let pg: PGlite;
let tables: string[];
const owner = { role: 'authenticated', sub: OWNER } as const;
const stranger = { role: 'authenticated', sub: STRANGER } as const;
const server = { role: 'service_role' } as const;

beforeAll(async () => {
  pg = await createDb();
  tables = (await pg.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'")).rows.map((r) => r.tablename);
  await as(pg, server, "insert into clients (name) values ('Test client')");
  await as(pg, server, "insert into connections (id, provider) values ('00000000-0000-4000-8000-0000000000aa', 'google')");
  await as(pg, server, "insert into connection_secrets values ('00000000-0000-4000-8000-0000000000aa', 'sealed')");
});

describe('who can read and write', () => {
  it('has row level security on every table', async () => {
    const off = await pg.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
    expect(off.rows).toEqual([]);
  });
  it('gives visitors nothing', async () => {
    for (const t of tables) await expect(as(pg, { role: 'anon' }, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
  });
  it('gives a signed-in stranger nothing', async () => {
    for (const t of tables) {
      const rows = await as(pg, stranger, `select * from ${t}`).catch((e: Error) => { expect(e.message).toMatch(/permission denied/); return []; });
      expect(rows, t).toEqual([]);
    }
    await expect(as(pg, stranger, "insert into clients (name) values ('x')")).rejects.toThrow(/row-level security/);
    await expect(as(pg, stranger, `insert into members values ('${STRANGER}', 'owner')`)).rejects.toThrow(/permission denied/);
  });
  it('lets the owner work, but never read secrets', async () => {
    expect(await as(pg, owner, 'select name from clients')).toHaveLength(1);
    await as(pg, owner, "insert into tasks (title) values ('A task')");
    await expect(as(pg, owner, 'select * from connection_secrets')).rejects.toThrow(/permission denied/);
    await expect(as(pg, owner, 'select * from oauth_states')).rejects.toThrow(/permission denied/);
  });
  it('asks for the second factor once it is turned on', async () => {
    await pg.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [OWNER]);
    expect(await as(pg, owner, 'select * from clients')).toEqual([]);
    expect(await as(pg, { ...owner, aal: 'aal2' }, 'select * from clients')).toHaveLength(1);
    await pg.query('delete from auth.mfa_factors');
  });
  it('keeps the activity log unchangeable', async () => {
    expect((await as(pg, owner, "select detail from audit_log where entity = 'clients'"))[0].detail).toContain('Test client');
    for (const who of [owner, server]) await expect(as(pg, who, 'delete from audit_log')).rejects.toThrow(/permission denied/);
    await expect(as(pg, owner, 'select * from claim_job()')).rejects.toThrow(/permission denied/);
  });
});

describe('job queue', () => {
  it('hands out each job once and retries a lost job only once', async () => {
    await as(pg, server, "insert into agent_jobs (agent_id) values ('sales')");
    expect(await as(pg, server, 'select * from claim_job()')).toHaveLength(1);
    expect(await as(pg, server, 'select * from claim_job()')).toHaveLength(0);
    const lose = () => pg.query("update agent_jobs set started_at = now() - interval '11 minutes'");
    await lose();
    expect(await as(pg, server, 'select * from claim_job()')).toHaveLength(1);
    await lose();
    expect(await as(pg, server, 'select * from claim_job()')).toHaveLength(0);
    expect((await as(pg, server, 'select status from agent_jobs'))[0].status).toBe('failed');
  });
  it('does not queue the same scheduled work twice', async () => {
    const add = () => as(pg, server, "insert into agent_jobs (agent_id, trigger) values ('jarvis', 'schedule')");
    await add();
    await expect(add()).rejects.toThrow(/duplicate key/);
  });
});
