import { waitUntil } from '@vercel/functions';
import { safeEqual } from '../server/crypto.js';
import { env, HttpError } from '../server/env.js';
import { adminDb, handle, json } from '../server/http.js';
import { work } from '../server/worker.js';

/** Runs queued agent jobs. Only the app itself can call this. */
export const POST = handle(async (request) => {
  if (!safeEqual(request.headers.get('authorization') ?? '', `Bearer ${env('CRON_SECRET')}`)) throw new HttpError(401, 'Not allowed.');
  waitUntil(work(adminDb()).catch((e) => console.error('worker', e)));
  return json({ started: true }, 202);
});
