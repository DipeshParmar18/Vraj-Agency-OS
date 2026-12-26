import { z } from 'zod';
import { randomToken, sha256, storageKey } from '../server/crypto.js';
import { appUrl, env, HttpError } from '../server/env.js';
import { GOOGLE_SCOPES, redirectUri } from '../server/google.js';
import { handle, json, must, requireOwner } from '../server/http.js';

const Body = z.object({ client_id: z.uuid(), connection_id: z.uuid().optional() });

/** Returns the Google sign-in address for one client. The state is single use and tied to this browser. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Choose a client first.');
  const { client_id, connection_id } = parsed.data;
  storageKey();
  // Reconnecting suggests the same Google account again.
  const old = connection_id ? must(await db.from('connections').select('label').match({ id: connection_id, client_id })) : [];
  const state = randomToken();
  must(await db.from('oauth_states').insert({ state_hash: sha256(state), client_id, expires_at: new Date(Date.now() + 600_000).toISOString() }).select('state_hash'));
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirectUri(), response_type: 'code', scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent select_account', state, ...(old.length && { login_hint: old[0].label }),
  }).toString();
  const secure = appUrl().startsWith('https:') ? ' Secure;' : '';
  return json({ url: url.href }, 200, [['Set-Cookie', `google_state=${state}; HttpOnly;${secure} SameSite=Lax; Path=/api/google-callback; Max-Age=600`]]);
});
