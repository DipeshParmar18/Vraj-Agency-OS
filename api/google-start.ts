import { randomToken, sha256 } from '../server/crypto.js';
import { env } from '../server/env.js';
import { GOOGLE_SCOPES, redirectUri } from '../server/google.js';
import { adminDb, handle, json, must, requireOwner } from '../server/http.js';

/** Returns the Google sign-in address. The state is single use and tied to this browser. */
export const POST = handle(async (request) => {
  const { userId } = await requireOwner(request);
  const state = randomToken();
  must(await adminDb().from('oauth_states').insert({ state_hash: sha256(state), user_id: userId, expires_at: new Date(Date.now() + 600_000).toISOString() }).select('state_hash'));
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirectUri(), response_type: 'code', scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent select_account', state,
  }).toString();
  const secure = env('APP_URL').startsWith('https:') ? ' Secure;' : '';
  return json({ url: url.href }, 200, { 'Set-Cookie': `google_state=${state}; HttpOnly;${secure} SameSite=Lax; Path=/api/google-callback; Max-Age=600` });
});
