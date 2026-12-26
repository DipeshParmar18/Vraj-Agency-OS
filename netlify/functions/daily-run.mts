import type { Config } from '@netlify/functions';
import { internalAuth, safeEqual } from '../../server/crypto.js';
import { runDaily } from '../../server/daily.js';
import { adminDb } from '../../server/http.js';

/** The daily work itself. It runs in the background because a scheduled function has only 30 seconds. */
export default async (request: Request) => {
  if (!safeEqual(request.headers.get('authorization') ?? '', internalAuth())) return;
  await runDaily(adminDb(), 600_000).then((r) => console.log('daily', r), (e) => console.error('daily', e));
};

export const config: Config = { path: '/api/daily', background: true };
