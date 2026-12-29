import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import { appFor, sameReturn, workingApp, type AppId } from '../shared/apps.js';
import { geminiSince } from './ai.js';
import { derive, randomToken, safeEqual, sha256 } from './crypto.js';
import { appUrl, HttpError } from './env.js';
import { must } from './http.js';

// The owner's Claude, ChatGPT or Google app signs in here with OAuth 2.1 (PKCE, rotating keys). The app never sees the owner's
// password, and this server never sees anything of the owner's account there.

const MINUTE = 60_000, CODE = 5 * MINUTE, ACCESS = 60 * MINUTE, REFRESH = 60 * 24 * 60 * MINUTE;
export const mcpUrl = () => `${appUrl()}/mcp`;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const nowIso = () => new Date().toISOString();

/** An error in the shape that OAuth asks for. */
export class OAuthError extends Error { constructor(public code: string, message: string) { super(message); } }

export const resourceInfo = () => ({ resource: mcpUrl(), authorization_servers: [appUrl()], bearer_methods_supported: ['header'], resource_name: 'Vraj Digital Marketing Ai Agency' });
export const serverInfo = () => ({
  issuer: appUrl(), authorization_endpoint: `${appUrl()}/allow`, token_endpoint: `${appUrl()}/oauth/token`, registration_endpoint: `${appUrl()}/oauth/register`,
  response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true,
});

// Registration saves nothing: the client ID carries the return addresses with a seal, so strangers cannot fill the database.
const seal = (body: string) => createHmac('sha256', derive('app-client')).update(body).digest('base64url');
export function register(input: unknown) {
  const parsed = z.object({ redirect_uris: z.array(z.string().max(500)).min(1).max(12) }).safeParse(input);
  const redirect_uris = parsed.data?.redirect_uris.filter(appFor) ?? []; // unknown addresses are left out
  if (!redirect_uris.length) throw new OAuthError('invalid_redirect_uri', 'This app cannot connect here.');
  const body = Buffer.from(JSON.stringify(redirect_uris)).toString('base64url');
  return { client_id: `${body}.${seal(body)}`, redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
}
function returnAddresses(clientId: string): string[] {
  const [body = '', mark = ''] = clientId.split('.');
  if (!safeEqual(mark, seal(body))) return [];
  return JSON.parse(Buffer.from(body, 'base64url').toString());
}

export const AllowRequest = z.object({
  client_id: z.string().max(3000), redirect_uri: z.string().max(500), response_type: z.literal('code'), state: z.string().max(3000).optional(),
  code_challenge: z.string().regex(/^[\w-]{43}$/), code_challenge_method: z.literal('S256'), resource: z.string().max(300).optional(),
});
const rightResource = (r?: string | null) => !r || r.replace(/\/$/, '') === mcpUrl();

/** The owner pressed Allow. Returns the address that hands the app its one-time code. */
export async function allow(db: SupabaseClient, r: z.infer<typeof AllowRequest>): Promise<string> {
  const app = appFor(r.redirect_uri);
  if (!app || !returnAddresses(r.client_id).some((u) => sameReturn(u, r.redirect_uri)) || !rightResource(r.resource)) throw new HttpError(400, 'This request did not come from an app that can connect here. Start again from the app.');
  const code = randomToken();
  // Requests that were allowed but never finished are cleared here.
  must(await db.from('app_links').delete().lt('code_until', nowIso()).select('id'));
  must(await db.from('app_links').insert({ name: app.name, app_hash: sha256(r.client_id), redirect_uri: r.redirect_uri, challenge: r.code_challenge, code_hash: sha256(code), code_until: later(CODE) }).select('id'));
  const back = new URL(r.redirect_uri);
  back.searchParams.set('code', code);
  if (r.state !== undefined) back.searchParams.set('state', r.state);
  back.searchParams.set('iss', appUrl());
  return back.href;
}

/** Swaps a one-time code, or the last renewal key, for new keys. Each works once. */
export async function token(db: SupabaseClient, f: URLSearchParams) {
  const app_hash = sha256(f.get('client_id') ?? '');
  const access = randomToken(), refresh = randomToken();
  const fresh = { code_hash: null, code_until: null, access_hash: sha256(access), access_until: later(ACCESS), refresh_hash: sha256(refresh), refresh_until: later(REFRESH) };
  if (!rightResource(f.get('resource'))) throw new OAuthError('invalid_target', 'These keys are only for this app.');
  let rows: { id: string }[];
  if (f.get('grant_type') === 'authorization_code') {
    const challenge = createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url');
    rows = must(await db.from('app_links').update(fresh).eq('code_hash', sha256(f.get('code') ?? '')).gt('code_until', nowIso())
      .eq('app_hash', app_hash).eq('redirect_uri', f.get('redirect_uri') ?? '').eq('challenge', challenge).select('id'));
  } else if (f.get('grant_type') === 'refresh_token') {
    rows = must(await db.from('app_links').update(fresh).eq('refresh_hash', sha256(f.get('refresh_token') ?? '')).gt('refresh_until', nowIso()).eq('app_hash', app_hash).select('id'));
  } else throw new OAuthError('unsupported_grant_type', 'This grant type is not supported.');
  if (!rows.length) throw new OAuthError('invalid_grant', 'This code or key has expired or was already used. Connect again.');
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS / 1000, refresh_token: refresh };
}

/** The app that the owner allowed, when the request carries its working key. */
export async function appOfKey(request: Request, db: SupabaseClient): Promise<AppId | null> {
  const key = request.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  if (!key) return null;
  const [row] = must(await db.from('app_links').update({ last_used_at: nowIso() }).eq('access_hash', sha256(key)).gt('access_until', nowIso()).select('redirect_uri'));
  return (row && appFor(row.redirect_uri)?.id) ?? null;
}

/** The apps that are connected now. Never includes a key. */
export async function connectedApps(db: SupabaseClient) {
  const rows = must(await db.from('app_links').select('id, name, redirect_uri, created_at, last_used_at').gt('refresh_until', nowIso()).order('created_at', { ascending: false }).limit(20));
  return rows.flatMap(({ redirect_uri, ...row }) => { const app = appFor(redirect_uri)?.id; return app ? [{ ...row, app }] : []; });
}

/** Every AI that is connected, the newest first: the owner's apps, and Gemini when it has a key. */
export async function connectedAis(db: SupabaseClient): Promise<{ app: AppId; created_at: string }[]> {
  const [apps, since] = await Promise.all([connectedApps(db), geminiSince(db)]);
  return [...apps, ...(since ? [{ app: 'gemini' as const, created_at: since }] : [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** The connected AI that does the agents' work now. */
export async function workingNow(db: SupabaseClient): Promise<AppId | null> {
  return workingApp(await connectedAis(db), must(await db.from('settings').select('working_app').single()).working_app);
}
