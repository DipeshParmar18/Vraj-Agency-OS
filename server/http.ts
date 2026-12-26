import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, HttpError } from './env.js';
import { PUBLIC_SUPABASE } from './supabase-env.js';

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Full database access. Server only. */
export function adminDb(): SupabaseClient {
  return createClient(env(...PUBLIC_SUPABASE.url), env('SUPABASE_SECRET_KEY'), noSession);
}

/** Returns the signed-in owner, or refuses. Checks the session, the role and two-factor. */
export async function requireOwner(request: Request): Promise<{ userId: string }> {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401, 'Please sign in.');
  const db = createClient(env(...PUBLIC_SUPABASE.url), env(...PUBLIC_SUPABASE.key), {
    ...noSession, global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const [{ data: user, error }, { data: owner, error: roleError }] = await Promise.all([
    db.auth.getUser(token), db.rpc('is_owner'),
  ]);
  if (error || !user.user) throw new HttpError(401, 'Your session has ended. Please sign in again.');
  if (roleError || owner !== true) throw new HttpError(403, 'This account does not have access.');
  return { userId: user.user.id };
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

/** Wraps a handler so unexpected errors are logged but never shown to the browser. */
export function handle(fn: (request: Request) => Promise<Response>) {
  return async (request: Request) => {
    try {
      return await fn(request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server. Please try again.' }, 500);
    }
  };
}

/** Throws on a database error so failures are never silent. */
export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(`Database: ${r.error.message}`);
  return r.data as NonNullable<T>;
}
