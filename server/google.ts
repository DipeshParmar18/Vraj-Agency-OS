import type { SupabaseClient } from '@supabase/supabase-js';
import type { SourceId } from '../shared/metrics.js';
import { decrypt } from './crypto.js';
import { env, HttpError } from './env.js';
import { must } from './http.js';

export const ADS_VERSION = 'v26';
export const GOOGLE_SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/adwords',
  'https://www.googleapis.com/auth/webmasters.readonly',
  'https://www.googleapis.com/auth/analytics.readonly',
];
export const redirectUri = () => `${env('APP_URL').replace(/\/$/, '')}/api/google-callback`;

/** The connection's stored credential, decrypted. */
export async function readSecret(db: SupabaseClient, connectionId: string) {
  const row = must(await db.from('connection_secrets').select('ciphertext').eq('connection_id', connectionId).single());
  return decrypt(row.ciphertext, connectionId);
}

export async function googleToken(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json() as { access_token?: string; refresh_token?: string; scope?: string; id_token?: string; error?: string };
  return { ok: res.ok, body };
}

export async function accessToken(db: SupabaseClient, connectionId: string) {
  const { ok, body } = await googleToken({ grant_type: 'refresh_token', refresh_token: await readSecret(db, connectionId) });
  if (ok && body.access_token) return body.access_token;
  if (body.error === 'invalid_grant') {
    must(await db.from('connections').update({ status: 'needs_reconnect' }).eq('id', connectionId).select());
    throw new HttpError(409, 'Google access has expired. Reconnect the Google account in Integrations.');
  }
  throw new HttpError(502, `Google sign-in failed (${body.error ?? 'unknown error'}).`);
}

async function call<T>(url: string, token: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const text = await res.text();
    let message = `status ${res.status}`;
    try {
      const j = JSON.parse(text);
      const e = (Array.isArray(j) ? j[0] : j).error;
      const detail = e?.details?.flatMap((d: { errors?: { message?: string }[] }) => d.errors ?? [])[0]?.message;
      message = detail || e?.message || message;
    } catch { /* not JSON: the status is enough */ }
    throw new HttpError(502, `Google said: ${message}`.slice(0, 400));
  }
  return res.json() as Promise<T>;
}

// Google Ads ------------------------------------------------------------------
type AdsRow = Record<string, any>;
async function adsQuery(token: string, customerId: string, loginId: string, query: string): Promise<AdsRow[]> {
  const chunks = await call<{ results?: AdsRow[] }[]>(
    `https://googleads.googleapis.com/${ADS_VERSION}/customers/${customerId}/googleAds:searchStream`, token, { query },
    loginId ? { 'login-customer-id': loginId } : {});
  return chunks.flatMap((c) => c.results ?? []);
}

export interface Account { id: string; name: string; loginId?: string }

export async function listAccounts(source: SourceId, token: string): Promise<Account[]> {
  if (source === 'gsc') {
    const r = await call<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>('https://www.googleapis.com/webmasters/v3/sites', token);
    return (r.siteEntry ?? []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser').map((s) => ({ id: s.siteUrl, name: s.siteUrl.replace('sc-domain:', '') }));
  }
  if (source === 'ga4') {
    const out: Account[] = [];
    let page = '';
    do {
      const r = await call<{ accountSummaries?: { displayName: string; propertySummaries?: { property: string; displayName: string }[] }[]; nextPageToken?: string }>(
        `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200&pageToken=${encodeURIComponent(page)}`, token);
      for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ id: p.property.replace('properties/', ''), name: `${p.displayName} (${a.displayName})` });
      page = r.nextPageToken ?? '';
    } while (page);
    return out;
  }
  const { resourceNames = [] } = await call<{ resourceNames?: string[] }>(`https://googleads.googleapis.com/${ADS_VERSION}/customers:listAccessibleCustomers`, token);
  const found = new Map<string, Account>();
  let lastError: unknown;
  for (const name of resourceNames.slice(0, 50)) {
    const root = name.replace('customers/', '');
    try {
      const rows = await adsQuery(token, root, root,
        "SELECT customer_client.id, customer_client.descriptive_name FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'");
      for (const r of rows) {
        const id = String(r.customerClient.id);
        if (!found.has(id)) found.set(id, { id, name: r.customerClient.descriptiveName || id, loginId: root });
      }
    } catch (e) { lastError = e; } // one closed account must not hide the others
  }
  if (!found.size && lastError) throw lastError;
  return [...found.values()];
}

// Pulling data ------------------------------------------------------------------
export interface Pulled { daily: { date: string; metric: string; value: number }[]; snapshot: unknown }
export interface Range { from: string; to: string; recentFrom: string }
const micros = (v: unknown) => Number(v ?? 0) / 1e6;

export async function pullAds(token: string, customerId: string, loginId: string, r: Range): Promise<Pulled> {
  const recent = `segments.date BETWEEN '${r.recentFrom}' AND '${r.to}'`;
  const [days, campaigns, terms] = await Promise.all([
    adsQuery(token, customerId, loginId, `SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${r.from}' AND '${r.to}'`),
    adsQuery(token, customerId, loginId, `SELECT campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value, metrics.search_impression_share FROM campaign WHERE ${recent} AND metrics.impressions > 0 ORDER BY metrics.cost_micros DESC LIMIT 30`),
    adsQuery(token, customerId, loginId, `SELECT search_term_view.search_term, campaign.name, metrics.cost_micros, metrics.clicks, metrics.conversions FROM search_term_view WHERE ${recent} AND metrics.clicks > 0 ORDER BY metrics.cost_micros DESC LIMIT 100`),
  ]);
  return {
    daily: days.flatMap((d) => {
      const date = d.segments.date as string, m = d.metrics ?? {};
      return [
        { date, metric: 'cost', value: micros(m.costMicros) }, { date, metric: 'clicks', value: Number(m.clicks ?? 0) },
        { date, metric: 'conversions', value: Number(m.conversions ?? 0) }, { date, metric: 'conversion_value', value: Number(m.conversionsValue ?? 0) },
      ];
    }),
    snapshot: {
      campaigns: campaigns.map((c) => ({ name: c.campaign.name, status: c.campaign.status, type: c.campaign.advertisingChannelType, daily_budget: micros(c.campaignBudget?.amountMicros), cost: micros(c.metrics.costMicros), clicks: Number(c.metrics.clicks ?? 0), impressions: Number(c.metrics.impressions ?? 0), conversions: c.metrics.conversions ?? 0, conversion_value: c.metrics.conversionsValue ?? 0, search_impression_share: c.metrics.searchImpressionShare ?? null })),
      search_terms: terms.map((t) => ({ term: t.searchTermView.searchTerm, campaign: t.campaign.name, cost: micros(t.metrics.costMicros), clicks: Number(t.metrics.clicks ?? 0), conversions: t.metrics.conversions ?? 0 })),
    },
  };
}

export async function pullGsc(token: string, site: string, r: Range): Promise<Pulled> {
  type Row = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
  const q = async (dimensions: string[], startDate: string, rowLimit: number) =>
    (await call<{ rows?: Row[] }>(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, token,
      { startDate, endDate: r.to, dimensions, rowLimit })).rows ?? [];
  const [days, queries, pages] = await Promise.all([q(['date'], r.from, 1000), q(['query', 'page'], r.recentFrom, 150), q(['page'], r.recentFrom, 60)]);
  const tidy = (x: Row) => ({ clicks: x.clicks, impressions: x.impressions, ctr: Number(x.ctr.toFixed(4)), position: Number(x.position.toFixed(1)) });
  return {
    daily: days.flatMap((d) => [
      { date: d.keys[0], metric: 'clicks', value: d.clicks }, { date: d.keys[0], metric: 'impressions', value: d.impressions },
      { date: d.keys[0], metric: 'position', value: d.position },
    ]),
    snapshot: { queries: queries.map((x) => ({ query: x.keys[0], page: x.keys[1], ...tidy(x) })), pages: pages.map((x) => ({ page: x.keys[0], ...tidy(x) })) },
  };
}

export async function pullGa4(token: string, property: string, r: Range): Promise<Pulled> {
  const report = async (dimension: string, startDate: string, limit: number, metrics: string[]) => {
    const out = await call<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(
      `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`, token,
      { dateRanges: [{ startDate, endDate: r.to }], dimensions: [{ name: dimension }], metrics: metrics.map((name) => ({ name })), limit: String(limit) });
    return (out.rows ?? []).map((x) => ({ key: x.dimensionValues[0].value, values: x.metricValues.map((v) => Number(v.value)) }));
  };
  const detail = ['sessions', 'keyEvents', 'engagementRate'];
  const [days, channels, landing, events] = await Promise.all([
    report('date', r.from, 1000, ['sessions', 'totalUsers', 'keyEvents', 'engagementRate']),
    report('sessionDefaultChannelGroup', r.recentFrom, 20, detail),
    report('landingPage', r.recentFrom, 40, detail),
    report('eventName', r.recentFrom, 40, ['eventCount', 'keyEvents']),
  ]);
  const shape = (label: string) => (x: { key: string; values: number[] }) => ({ [label]: x.key, sessions: x.values[0], key_events: x.values[1], engagement_rate: Number(x.values[2].toFixed(3)) });
  return {
    daily: days.flatMap((d) => {
      const date = `${d.key.slice(0, 4)}-${d.key.slice(4, 6)}-${d.key.slice(6)}`;
      return ['sessions', 'users', 'key_events', 'engagement_rate'].map((metric, i) => ({ date, metric, value: d.values[i] }));
    }),
    snapshot: { channels: channels.map(shape('channel')), landing_pages: landing.map(shape('page')), events: events.map((e) => ({ event: e.key, count: e.values[0], key_events: e.values[1] })) },
  };
}
