import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, HttpError } from './env.js';
import { hasSession } from './session.js';

/** The database, with full access. Server only: browsers have no access at all. */
export function adminDb(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

/** Refuses anyone who is not signed in. Returns the database, so a page cannot reach it without this check. */
export async function requireOwner(request: Request): Promise<SupabaseClient> {
  const db = adminDb();
  if (!(await hasSession(request, db))) throw new HttpError(401, 'Please sign in again.');
  return db;
}

export function json(data: unknown, status = 200, headers: [string, string][] = []) {
  return Response.json(data, { status, headers: [['Cache-Control', 'no-store'], ...headers] });
}

/** Wraps a handler so unexpected errors are logged but never shown to the browser. */
export function handle(fn: (request: Request) => Promise<Response>) {
  return async (request: Request) => {
    try {
      return await fn(request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, retry_at: e.retryAt }, e.status);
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
