import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { demoApi, demoJarvis, demoStore } from './demo.js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** Null when Supabase is not set up. The app then runs on sample data, held in memory only. */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
export const isDemo = !supabase;

export interface Query { eq?: Record<string, string | boolean>; gte?: [string, string]; order?: string; ascending?: boolean; limit?: number }
export interface Store {
  list(table: string, q?: Query): Promise<unknown[]>;
  insert(table: string, row: object): Promise<unknown>;
  update(table: string, match: Record<string, string | boolean>, patch: object): Promise<void>;
  remove(table: string, id: string): Promise<void>;
  rpc(name: string): Promise<unknown>;
}

const PAGE = 1000;
const live = (sb: SupabaseClient): Store => ({
  async list(table, q = {}) {
    const rows: unknown[] = [];
    for (;;) {
      let r = sb.from(table).select('*');
      for (const [k, v] of Object.entries(q.eq ?? {})) r = r.eq(k, v);
      if (q.gte) r = r.gte(...q.gte);
      if (q.order) r = r.order(q.order, { ascending: q.ascending ?? false });
      if (table === 'metric_daily') r = r.order('source').order('metric');
      const end = q.limit ?? rows.length + PAGE;
      const { data, error } = await r.range(rows.length, end - 1);
      if (error) throw new Error(friendly(error.message));
      rows.push(...data);
      if (q.limit || data.length < PAGE) return rows;
    }
  },
  async insert(table, row) {
    const { data, error } = await sb.from(table).insert(row).select().single();
    if (error) throw new Error(friendly(error.message));
    return data;
  },
  async update(table, match, patch) {
    const { data, error } = await sb.from(table).update(patch).match(match).select();
    if (error) throw new Error(friendly(error.message));
    if (!data.length) throw new Error('Nothing was saved. Refresh the page and try again.');
  },
  async remove(table, id) {
    const { error } = await sb.from(table).delete().eq('id', id);
    if (error) throw new Error(friendly(error.message));
  },
  async rpc(name) {
    const { data, error } = await sb.rpc(name);
    if (error) throw new Error(friendly(error.message));
    return data;
  },
});
const friendly = (m: string) => (/fetch|network/i.test(m) ? 'Could not reach the database. Check your connection.' : m);

export const store: Store = supabase ? live(supabase) : demoStore;

// A very small cache: components read by table, and a change refreshes everyone reading that table.
const listeners = new Map<string, Set<() => void>>();
export function refresh(...tables: string[]) {
  for (const t of tables) listeners.get(t)?.forEach((f) => f());
}

export function useQuery<T>(tables: string[], fn: () => Promise<T>, key = ''): { data: T | undefined; error: string; reload: () => void } {
  const [state, setState] = useState<{ key: string; data?: T; error: string }>({ key, error: '' });
  const id = tables.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => {
    let current = true;
    fn().then((data) => current && setState({ key, data, error: '' }), (e: Error) => current && setState((s) => ({ ...s, key, error: e.message })));
    return () => { current = false; };
  }, [id, key]);
  useEffect(() => {
    let cancel = load();
    const again = () => { cancel(); cancel = load(); };
    for (const t of tables) {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(again);
    }
    return () => { cancel(); for (const t of tables) listeners.get(t)!.delete(again); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  return { data: state.key === key ? state.data : undefined, error: state.error, reload: load };
}

export function useTable<T>(table: string, q: Query = {}) {
  return useQuery<T[]>([table], () => store.list(table, q) as Promise<T[]>, JSON.stringify(q));
}

// Server calls -------------------------------------------------------------------
async function headers() {
  const { data } = await supabase!.auth.getSession();
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` };
}

export async function api<T>(path: string, body: object = {}): Promise<T> {
  if (isDemo) return demoApi(path, body) as Promise<T>;
  let res: Response;
  try { res = await fetch(`/api/${path}`, { method: 'POST', headers: await headers(), body: JSON.stringify(body) }); }
  catch { throw new Error('Could not reach the server. Check your connection.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? `The server returned an error (${res.status}).`);
  return data as T;
}

export type JarvisEvent = { type: 'start'; conversation_id: string } | { type: 'text'; text: string } | { type: 'tool'; name: string } | { type: 'done' } | { type: 'error'; error: string };

export async function askJarvis(conversationId: string | null, message: string, onEvent: (e: JarvisEvent) => void, signal: AbortSignal) {
  if (isDemo) return demoJarvis(conversationId, message, onEvent);
  const res = await fetch('/api/jarvis', { method: 'POST', headers: await headers(), body: JSON.stringify({ conversation_id: conversationId, message }), signal });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? 'Jarvis could not be reached.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '', finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const parts = buffer.split('\n\n');
    buffer = parts.pop()!;
    for (const p of parts) if (p.startsWith('data: ')) {
      const e = JSON.parse(p.slice(6)) as JarvisEvent;
      finished ||= e.type === 'done' || e.type === 'error';
      onEvent(e);
    }
  }
  if (!finished) throw new Error('The connection to Jarvis was cut off. Please ask again.');
}
