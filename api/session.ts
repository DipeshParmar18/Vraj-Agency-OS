import { z } from 'zod';
import { HttpError, hasEnv, REQUIRED } from '../server/env.js';
import { adminDb, handle, json, must } from '../server/http.js';
import { endSession, hasSession, passwordMatches, startSession, visitor } from '../server/session.js';

const WINDOW_MS = 15 * 60_000;
const PER_VISITOR = 10;
const IN_TOTAL = 100;

/** Tells the app whether to show the sign-in page, and which settings are still missing. */
export const GET = handle(async (request) => {
  const missing = REQUIRED.filter((k) => !hasEnv(k));
  return json({ signed_in: !missing.length && hasSession(request), missing });
});

/** Checks the access password. */
export const POST = handle(async (request) => {
  const parsed = z.object({ password: z.string().min(1).max(500) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Enter the access password.');
  const db = adminDb(), source = visitor(request), since = new Date(Date.now() - WINDOW_MS).toISOString();
  // Each try is recorded before it is counted, so many tries at once cannot slip through.
  must(await db.from('login_attempts').insert({ source }).select('id'));
  const recent = () => db.from('login_attempts').select('id', { count: 'exact', head: true }).gte('at', since);
  const [own, all] = await Promise.all([recent().eq('source', source), recent()]);
  if (own.error || all.error) throw new Error((own.error ?? all.error)!.message);
  if ((own.count ?? 0) > PER_VISITOR || (all.count ?? 0) > IN_TOTAL) throw new HttpError(429, 'Too many tries. Wait 15 minutes, then try again.');
  if (!passwordMatches(parsed.data.password)) throw new HttpError(401, 'That password is not right.');
  must(await db.from('login_attempts').delete().eq('source', source).select('id'));
  return json({ signed_in: true }, 200, { 'Set-Cookie': startSession(request) });
});

export const DELETE = handle(async (request) => json({ signed_in: false }, 200, { 'Set-Cookie': endSession(request) }));
