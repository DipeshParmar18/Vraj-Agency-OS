import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env, HttpError } from './env.js';

/** Locks saved Google and Clarity tokens. Call it before starting anything that will save one. */
export function storageKey(): Buffer {
  const secret = env('ENCRYPTION_KEY');
  if (secret.length < 32) throw new HttpError(503, 'ENCRYPTION_KEY must be at least 32 random characters. See the README.');
  return createHmac('sha256', secret).update('storage').digest();
}

/** A separate key for each short-lived purpose. Nothing saved depends on it, so the Supabase key can be replaced at any time. */
export const derive = (purpose: string) => createHmac('sha256', env('SUPABASE_SECRET_KEY')).update(purpose).digest();

/** AES-256-GCM. `context` ties the ciphertext to one row, so it cannot be moved to another. */
export function encrypt(plain: string, context: string, key = storageKey()) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}

export function decrypt(sealed: string, context: string, key = storageKey()) {
  const [v, iv, tag, body] = sealed.split('.');
  if (v !== 'v1') throw new Error('Unknown secret format');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 });
  d.setAAD(Buffer.from(context)).setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
export function safeEqual(a: string, b: string) {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

/** Proves that a call came from the app itself. */
export const internalAuth = () => `Bearer ${derive('internal').toString('base64url')}`;
