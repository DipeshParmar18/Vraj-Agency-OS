import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkPassword, MIN_PASSWORD, sendLink, setPassword } from '../server/account.js';
import { aiReady } from '../server/ai.js';
import { HttpError, hasEnv, REQUIRED } from '../server/env.js';
import { adminDb, handle, json, must } from '../server/http.js';
import { claudeStarts } from '../server/claude-run.js';
import { connectedApps } from '../server/app-links.js';
import { endSession, forgetPassword, hasSession, keepPassword, keptPassword, startSession, visitor } from '../server/session.js';

const WINDOW_MS = 15 * 60_000;
const PER_VISITOR = 10;
const IN_TOTAL = 100;

const email = z.string().trim().max(320).pipe(z.email());
const newPassword = z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`).refine((p) => Buffer.byteLength(p) <= 72, 'Use a shorter password, up to 72 characters.');
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sign_in'), email, password: z.string().min(1).max(500) }),
  // password: a string at sign-up, null when it was forgotten, left out to send again. waiting: a link was just sent, so no new one.
  z.object({ action: z.literal('link'), email, password: newPassword.nullish(), waiting: z.boolean().optional() }),
  z.object({ action: z.literal('set_password'), token: z.string().min(1).max(5000), password: newPassword.optional() }),
]);

/** Tells the app whether to show the sign-in page, which settings are still missing, and whether the agents have an AI. */
export const GET = handle(async (request) => {
  const missing = REQUIRED.filter((k) => !hasEnv(k));
  const signedIn = !missing.length && await hasSession(request, adminDb());
  const owner = signedIn ? (await adminDb().from('owner').select('email').maybeSingle()).data : null;
  const app = signedIn && (await connectedApps(adminDb())).length > 0;
  const ai = signedIn && await aiReady(adminDb());
  // starts: a task that is given to an agent can start at once, here or in Claude.
  return json({ signed_in: signedIn, missing, ai, starts: ai || (app && await claudeStarts(adminDb())), app, ...(owner && { email: owner.email }) });
});

/** Each try is recorded before it is counted, so many tries at once cannot slip through. */
async function slowDown(db: SupabaseClient, source: string) {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  must(await db.from('login_attempts').insert({ source }).select('id'));
  const recent = () => db.from('login_attempts').select('id', { count: 'exact', head: true }).gte('at', since);
  const [own, all] = await Promise.all([recent().eq('source', source), recent()]);
  if (own.error || all.error) throw new Error((own.error ?? all.error)!.message);
  if ((own.count ?? 0) > PER_VISITOR || (all.count ?? 0) > IN_TOTAL) throw new HttpError(429, 'Too many tries. Wait 15 minutes, then try again.');
}

/** Signs in, emails a link, or sets the password after the link was opened. */
export const POST = handle(async (request) => {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.path[0] === 'password' ? parsed.error.issues[0].message : 'Enter a valid email address.');
  const b = parsed.data, db = adminDb(), source = visitor(request);
  await slowDown(db, source);
  if (b.action === 'link') {
    if (!b.waiting) await sendLink(db, b.email);
    const { password } = b;
    return json({ sent: true }, 200, password === undefined ? [] : [['Set-Cookie', password === null ? forgetPassword(request) : keepPassword(request, b.email, password)]]);
  }
  if (b.action === 'sign_in') await checkPassword(db, b.email, b.password);
  else {
    if (!(await setPassword(db, b.token, (owner) => b.password ?? keptPassword(request, owner)))) return json({ signed_in: false });
    must(await db.from('sign_ins').delete().gte('expires_at', '-infinity').select('token_hash')); // signs out every device
    must(await db.from('app_links').delete().gte('created_at', '-infinity').select('id')); // and disconnects every app
  }
  must(await db.from('login_attempts').delete().eq('source', source).select('id'));
  return json({ signed_in: true }, 200, [['Set-Cookie', await startSession(request, db)], ['Set-Cookie', forgetPassword(request)]]);
});

export const DELETE = handle(async (request) => json({ signed_in: false }, 200, [['Set-Cookie', await endSession(request, adminDb())]]));
