import type { SupabaseClient } from '@supabase/supabase-js';
import { daysAgo, type SourceId } from '../shared/metrics.js';
import { pullClarity } from './clarity.js';
import { HttpError } from './env.js';
import { accessToken, pullAds, pullGa4, pullGsc, readSecret, type Pulled } from './google.js';
import { must } from './http.js';

export interface SourceRow { id: string; client_id: string; connection_id: string; source: SourceId; external_id: string; login_customer_id: string }

/** Pulls one source for one client. A failure is stored on the source so the app can show it. */
export async function syncSource(db: SupabaseClient, s: SourceRow): Promise<{ ok: boolean; error?: string }> {
  try {
    const range = { from: daysAgo(90), to: daysAgo(1), recentFrom: daysAgo(30) };
    let pulled: Pulled;
    if (s.source === 'clarity') pulled = await pullClarity(await readSecret(db, s.connection_id));
    else {
      const token = await accessToken(db, s.connection_id);
      pulled = s.source === 'google_ads' ? await pullAds(token, s.external_id, s.login_customer_id, range)
        : s.source === 'gsc' ? await pullGsc(token, s.external_id, range)
        : await pullGa4(token, s.external_id, range);
    }
    const rows = pulled.daily.map((d) => ({ client_id: s.client_id, source: s.source, ...d }));
    if (rows.length) must(await db.from('metric_daily').upsert(rows).select('date').limit(1));
    must(await db.from('source_snapshots').upsert({ client_id: s.client_id, source: s.source, captured_at: new Date().toISOString(), payload: pulled.snapshot }).select('source'));
    must(await db.from('client_sources').update({ last_synced_at: new Date().toISOString(), last_error: '' }).eq('id', s.id).select('id'));
    return { ok: true };
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('sync', s.source, e);
    const error = e instanceof HttpError ? e.message : 'The sync failed. It will be tried again tomorrow.';
    await db.from('client_sources').update({ last_error: error }).eq('id', s.id);
    return { ok: false, error };
  }
}
