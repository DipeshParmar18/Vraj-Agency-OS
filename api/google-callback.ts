import { encrypt, safeEqual, sha256 } from '../server/crypto.js';
import { env } from '../server/env.js';
import { googleToken, redirectUri } from '../server/google.js';
import { adminDb, must } from '../server/http.js';

const back = (result: string) => new Response(null, {
  status: 303, headers: { Location: `${env('APP_URL').replace(/\/$/, '')}/integrations?google=${result}`, 'Cache-Control': 'no-store', 'Set-Cookie': 'google_state=; HttpOnly; Path=/api/google-callback; Max-Age=0' },
});

/** Google sends the owner back here. Stores the long-lived token encrypted. */
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams;
    const state = q.get('state') ?? '', code = q.get('code');
    const cookie = request.headers.get('cookie')?.match(/(?:^|;\s*)google_state=([^;]+)/)?.[1] ?? '';
    if (!state || !cookie || !safeEqual(state, cookie)) return back('expired');
    const db = adminDb();
    // Deleting the row while reading it makes the state work only once.
    const used = must(await db.from('oauth_states').delete().eq('state_hash', sha256(state)).gt('expires_at', new Date().toISOString()).select('user_id'));
    if (!used.length) return back('expired');
    if (!code) return back('cancelled');

    const { ok, body } = await googleToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
    if (!ok || !body.refresh_token) { console.error('google token', body.error); return back('failed'); }
    // The ID token came straight from Google over https, so its email can be read as is.
    const email = String(JSON.parse(Buffer.from((body.id_token ?? '').split('.')[1] ?? 'e30', 'base64url').toString()).email ?? 'Google account');

    const known = must(await db.from('connections').select('id').eq('provider', 'google').eq('label', email).limit(1));
    const row = { provider: 'google', label: email, status: 'connected', scopes: body.scope ?? '' };
    const { id } = known.length
      ? must(await db.from('connections').update(row).eq('id', known[0].id).select('id').single())
      : must(await db.from('connections').insert(row).select('id').single());
    must(await db.from('connection_secrets').upsert({ connection_id: id, ciphertext: encrypt(body.refresh_token, id) }).select('connection_id'));
    return back('connected');
  } catch (e) {
    console.error(e);
    return back('failed');
  }
}
