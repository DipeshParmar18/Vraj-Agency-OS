import type { Config } from '@netlify/functions';
import { internalAuth, safeEqual } from '../../server/crypto.js';
import { adminDb } from '../../server/http.js';
import { work } from '../../server/worker.js';

/** Runs queued agent jobs in the background, for up to 15 minutes. Only the app itself can start it. */
export default async (request: Request) => {
  if (!safeEqual(request.headers.get('authorization') ?? '', internalAuth())) return;
  await work(adminDb(), 600_000).catch((e) => console.error('worker', e));
};

export const config: Config = { path: '/api/worker', background: true };
