import type { SupabaseClient } from '@supabase/supabase-js';
import { createHmac } from 'node:crypto';
import { derive, randomToken, sha256 } from './crypto.js';

const DAYS = 30;

/** SameSite=Strict means no other website can make the browser send this cookie. */
function cookie(request: Request, value: string, maxAge: number) {
  const local = ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
  return `session=${value}; Path=/; HttpOnly;${local ? '' : ' Secure;'} SameSite=Strict; Max-Age=${maxAge}`;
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

/** The visitor's address, from the header that each host sets itself and a visitor cannot fake. */
export function visitor(request: Request): string {
  const h = request.headers;
  const ip = process.env.SITE_ID ? h.get('x-nf-client-connection-ip') : process.env.VERCEL ? h.get('x-real-ip') : null;
  return createHmac('sha256', derive('visitor')).update(ip ?? 'unknown').digest('base64url').slice(0, 22);
}
