import type { Config } from '@netlify/functions';
import { internalAuth } from '../../server/crypto.js';
import { appUrl } from '../../server/env.js';

/** Netlify's daily alarm clock, at 8:00 AM India time. Nobody can open it from the web. */
export default async () => {
  const res = await fetch(`${appUrl()}/api/daily`, { method: 'POST', headers: { Authorization: internalAuth() } });
  if (!res.ok) throw new Error(`The daily run did not start (status ${res.status}).`);
};

export const config: Config = { schedule: '30 2 * * *' };
