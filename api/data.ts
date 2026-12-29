import { z } from 'zod';
import { HttpError } from '../server/env.js';
import { handle, json, requireOwner } from '../server/http.js';

type Op = 'list' | 'insert' | 'update' | 'remove';
const VIEW: Op[] = ['list'];
const EDIT: Op[] = ['list', 'update'];
const ALL: Op[] = ['list', 'insert', 'update', 'remove'];
// What the app's pages may do. Saved keys and sign-in records are left out on purpose.
const ACCESS = new Map<string, Op[]>(Object.entries({
  clients: ALL, goals: ALL, leads: ALL, tasks: ALL, agent_skills: ALL,
  meetings: ALL, proposals: ALL, agreements: ALL, checklist_items: ALL, reports: ALL, invoices: ALL, payments: ['list', 'insert', 'remove'],
  settings: EDIT, agent_settings: EDIT, work_items: EDIT,
  conversations: ['list', 'remove'],
  agent_jobs: VIEW, messages: VIEW, connections: VIEW, client_sources: VIEW, metric_daily: VIEW, source_snapshots: VIEW, audit_log: VIEW,
}));

const name = z.string().regex(/^[a-z_]{1,40}$/);
const values = z.record(name, z.union([z.string().max(2000), z.boolean()]));
const row = z.record(name, z.unknown()).refine((r) => Object.keys(r).length > 0);
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list'), table: name, eq: values.default({}), gte: z.tuple([name, z.string().max(100)]).optional(), order: z.array(name).max(3).default([]), ascending: z.boolean().default(false), from: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(1000).default(1000) }),
  z.object({ op: z.literal('insert'), table: name, row }),
  z.object({ op: z.literal('update'), table: name, match: values.refine((m) => Object.keys(m).length > 0), patch: row }),
  z.object({ op: z.literal('remove'), table: name, id: z.string().uuid() }),
  z.object({ op: z.literal('call'), fn: z.enum(['goal_progress', 'ai_requests_today']) }),
]);

/** Everything the pages read and save. The browser never reaches the database itself. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'That request is not valid.');
  const b = parsed.data;
  const done = (r: { data: unknown; error: { message: string } | null }) => {
    if (r.error) { console.error('data', b.op, r.error.message); throw new HttpError(400, r.error.message.slice(0, 300)); }
    return json({ data: r.data });
  };
  if (b.op === 'call') return done(await db.rpc(b.fn));
  if (!ACCESS.get(b.table)?.includes(b.op)) throw new HttpError(403, 'That is not allowed.');
  switch (b.op) {
    case 'list': {
      let q = db.from(b.table).select('*').match(b.eq);
      if (b.gte) q = q.gte(...b.gte);
      b.order.forEach((column, i) => { q = q.order(column, { ascending: i > 0 || b.ascending }); });
      return done(await q.range(b.from, b.from + b.limit - 1));
    }
    case 'insert': return done(await db.from(b.table).insert(b.row).select().single());
    case 'update': return done(await db.from(b.table).update(b.patch).match(b.match).select());
    case 'remove': return done(await db.from(b.table).delete().eq('id', b.id).select('id'));
  }
});
