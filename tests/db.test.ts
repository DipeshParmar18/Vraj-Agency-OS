import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, STRANGER } from './fake-supabase.js';

let pg: PGlite;
let tables: string[];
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
  it('gives nothing to anyone but the server, even with a Supabase login', async () => {
    for (const who of [{ role: 'anon' }, stranger] as const) {
      for (const t of tables) {
        await expect(as(pg, who, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
        await expect(as(pg, who, `delete from ${t}`), t).rejects.toThrow(/permission denied/);
      }
      for (const f of ['claim_job', 'goal_progress', 'ai_requests_today']) await expect(as(pg, who, `select * from ${f}()`), f).rejects.toThrow(/permission denied/);
    }
  });
  it('keeps the activity log unchangeable', async () => {
    expect((await as(pg, server, "select detail from audit_log where entity = 'clients'"))[0].detail).toContain('Test client');
    await expect(as(pg, server, 'delete from audit_log')).rejects.toThrow(/permission denied/);
  });
});

describe('agents', () => {
  const add = (content: string, enabled = true) => as(pg, server, "insert into agent_skills (agent_id, title, content, enabled) values ('seo', 'S', $1, $2) returning id", [content, enabled]);
  it('limits how much an agent has to read', async () => {
    await add('x'.repeat(40_000));
    await expect(add('x'.repeat(20_001))).rejects.toThrow(/60,000 characters/);
    const [off] = await add('x'.repeat(20_001), false);
    await expect(as(pg, server, 'update agent_skills set enabled = true where id = $1', [off.id])).rejects.toThrow(/60,000 characters/);
    await add('x'.repeat(20_000));
  });
  it('accepts only real pictures', async () => {
    const set = (v: string) => as(pg, server, "update agent_settings set avatar = $1 where agent_id = 'seo'", [v]);
    await set('data:image/jpeg;base64,AAAA');
    for (const bad of ['https://evil.test/x.png', 'data:image/svg+xml;base64,AAAA', 'javascript:alert(1)']) await expect(set(bad), bad).rejects.toThrow(/check constraint/);
  });
  it('counts free and paid requests apart, and keeps Claude off by default', async () => {
    await as(pg, server, "insert into ai_usage (agent_id, model, input_tokens, output_tokens) values ('seo', 'gemini-x', 1, 1), ('jarvis', 'claude-x', 1, 1), ('seo', 'gemini-x', 1, 1)");
    expect((await as(pg, server, 'select ai_requests_today() as free, ai_requests_today(true) as paid'))[0]).toMatchObject({ free: 2, paid: 1 });
    expect((await as(pg, server, 'select daily_claude_requests as n from settings'))[0].n).toBe(0);
  });
});

describe('task stages', () => {
  it('moves through every stage and records when it was done', async () => {
    const [{ id }] = await as(pg, server, "insert into tasks (title) values ('T') returning id");
    const move = async (status: string) => (await as(pg, server, 'update tasks set status = $2 where id = $1 returning done_at', [id, status]))[0].done_at;
    for (const s of ['in_progress', 'review', 'approved']) expect(await move(s)).toBeNull();
    const first = await move('done');
    expect(first).not.toBeNull();
    expect(await move('done')).toEqual(first);
    expect(await move('review')).toBeNull();
    await expect(move('lost')).rejects.toThrow(/check constraint/);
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
