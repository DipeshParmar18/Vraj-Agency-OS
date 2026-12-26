import type { SupabaseClient } from '@supabase/supabase-js';
import { createHmac } from 'node:crypto';
import { decrypt, derive, encrypt, randomToken, sha256 } from './crypto.js';

const DAYS = 30;

/** SameSite=Strict means no other website can make the browser send this cookie. */
function cookie(request: Request, value: string, maxAge: number, name = 'session') {
  const local = ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
  return `${name}=${value}; Path=/; HttpOnly;${local ? '' : ' Secure;'} SameSite=Strict; Max-Age=${maxAge}`;
}
const tokenOf = (request: Request) => request.headers.get('cookie')?.match(/(?:^|;\s*)session=([\w-]{43})(?:;|$)/)?.[1];

/** Remembers this browser. Returns the cookie to send. */
export async function startSession(request: Request, db: SupabaseClient): Promise<string> {
  const token = randomToken();
  const { error } = await db.from('sign_ins').insert({ token_hash: sha256(token), expires_at: new Date(Date.now() + DAYS * 86_400_000).toISOString() });
  if (error) throw new Error(error.message);
  return cookie(request, token, DAYS * 86_400);
}

export async function endSession(request: Request, db: SupabaseClient): Promise<string> {
  const token = tokenOf(request);
  const { error } = token ? await db.from('sign_ins').delete().eq('token_hash', sha256(token)) : { error: null };
  if (error) throw new Error(error.message);
  return cookie(request, '', 0);
}

export async function hasSession(request: Request, db: SupabaseClient): Promise<boolean> {
  const token = tokenOf(request);
  if (!token) return false;
  const { data, error } = await db.from('sign_ins').select('token_hash').eq('token_hash', sha256(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

const HOUR = 3600;
const NEW_PASSWORD = 'new_password';
/** Keeps the password chosen at sign-up, locked, in the browser that chose it. It counts only once that same browser
 *  opens the emailed link, so a password typed by a stranger never reaches the account. */
export function keepPassword(request: Request, email: string, password: string): string {
  const value = encrypt(JSON.stringify({ password, until: Date.now() + HOUR * 1000 }), email.toLowerCase(), derive(NEW_PASSWORD));
  return cookie(request, value, HOUR, NEW_PASSWORD);
}
export const forgetPassword = (request: Request) => cookie(request, '', 0, NEW_PASSWORD);

/** The password this browser chose for this email within the last hour, if any. */
export function keptPassword(request: Request, email: string): string | null {
  const value = request.headers.get('cookie')?.match(/(?:^|;\s*)new_password=([\w+/=.]+)/)?.[1];
  if (!value) return null;
  try {
    const kept = JSON.parse(decrypt(value, email, derive(NEW_PASSWORD))) as { password: string; until: number };
    return kept.until > Date.now() ? kept.password : null;
  } catch { return null; } // changed, or meant for another email
}

/** The visitor's address, from the header that each host sets itself and a visitor cannot fake. */
export function visitor(request: Request): string {
  const h = request.headers;
  const ip = process.env.SITE_ID ? h.get('x-nf-client-connection-ip') : process.env.VERCEL ? h.get('x-real-ip') : null;
  return createHmac('sha256', derive('visitor')).update(ip ?? 'unknown').digest('base64url').slice(0, 22);
}
