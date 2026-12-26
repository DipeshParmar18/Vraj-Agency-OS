import { createHash, createHmac } from 'node:crypto';
import { derive, safeEqual } from './crypto.js';
import { env, HttpError } from './env.js';

const DAYS = 30;
const MIN_LENGTH = 12;

function password() {
  const p = env('APP_PASSWORD');
  if (p.length < MIN_LENGTH) throw new HttpError(503, `APP_PASSWORD is too short. Use at least ${MIN_LENGTH} characters.`);
  return p;
}
// The password is part of the key, so changing it signs out every device.
const sign = (expires: string) => createHmac('sha256', derive('session')).update(`${expires}.${createHash('sha256').update(password()).digest('hex')}`).digest('base64url');

/** SameSite=Strict means no other website can make the browser send this cookie. */
function cookie(request: Request, value: string, maxAge: number) {
  const local = ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
  return `session=${value}; Path=/; HttpOnly;${local ? '' : ' Secure;'} SameSite=Strict; Max-Age=${maxAge}`;
}

export const passwordMatches = (given: string) => safeEqual(given, password());
export function startSession(request: Request) {
  const expires = String(Date.now() + DAYS * 86_400_000);
  return cookie(request, `${expires}.${sign(expires)}`, DAYS * 86_400);
}
export const endSession = (request: Request) => cookie(request, '', 0);

export function hasSession(request: Request): boolean {
  const [, expires, signature] = request.headers.get('cookie')?.match(/(?:^|;\s*)session=(\d+)\.([\w-]+)/) ?? [];
  return Boolean(expires) && safeEqual(signature, sign(expires)) && Number(expires) > Date.now();
}

/** The visitor's address, from the header that each host sets itself and a visitor cannot fake. */
export function visitor(request: Request): string {
  const h = request.headers;
  const ip = process.env.SITE_ID ? h.get('x-nf-client-connection-ip') : process.env.VERCEL ? h.get('x-real-ip') : null;
  return createHmac('sha256', derive('visitor')).update(ip ?? 'unknown').digest('base64url').slice(0, 22);
}
