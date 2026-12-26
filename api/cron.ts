import { safeEqual } from '../server/crypto.js';
import { runDaily } from '../server/daily.js';
import { env, HttpError } from '../server/env.js';
import { adminDb, handle, json } from '../server/http.js';

/** The daily run when the app is hosted on Vercel. Netlify uses netlify/functions/daily.mts. */
export const GET = handle(async (request) => {
  if (!safeEqual(request.headers.get('authorization') ?? '', `Bearer ${env('CRON_SECRET')}`)) throw new HttpError(401, 'Not allowed.');
  return json(await runDaily(adminDb()));
});
