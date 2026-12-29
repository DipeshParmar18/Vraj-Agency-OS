import { useCallback, useEffect, useState } from 'react';
import { demoApi, demoJarvis, demoStore } from './demo.js';

/** True only in the preview, which runs on sample data held in memory. */
export const isDemo = import.meta.env.VITE_DEMO === '1';

export interface Query { eq?: Record<string, string | boolean>; gte?: [string, string]; order?: string; ascending?: boolean; limit?: number }
export interface Store {
  list(table: string, q?: Query): Promise<unknown[]>;
  insert(table: string, row: object): Promise<unknown>;
  update(table: string, match: Record<string, string | boolean>, patch: object): Promise<void>;
  remove(table: string, id: string): Promise<void>;
  rpc(name: string): Promise<unknown>;
}

// Server calls -------------------------------------------------------------------
const signedOut = new Set<() => void>();
/** Runs when the server says the session has ended. Returns a function that stops listening. */
export function onSignedOut(fn: () => void) { signedOut.add(fn); return () => { signedOut.delete(fn); }; }

async function send(path: string, method: string, body?: object, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try { res = await fetch(`/api/${path}`, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal }); }
  catch (e) { if (signal?.aborted) throw e; throw new Error('Could not reach the server. Check your connection.'); }
  if (res.status === 401 && path !== 'session') signedOut.forEach((f) => f());
  return res;
}
export async function serverCall<T>(path: string, method = 'POST', body?: object): Promise<T> {
  const res = await send(path, method, body);
  const data = await res.json().catch(() => null);
  const again = data?.retry_at ? ` You can try again at ${new Date(data.retry_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, or a little sooner.` : '';
  if (!res.ok || !data) throw new Error((data?.error ?? `The server returned an error (${res.status}).`) + again);
  return data as T;
}
export const signOut = async () => { await serverCall('session', 'DELETE'); signedOut.forEach((f) => f()); };

const PAGE = 1000;
const data = async <T>(body: object) => (await serverCall<{ data: T }>('data', 'POST', body)).data;
const live: Store = {
  async list(table, q = {}) {
    const rows: unknown[] = [];
    const order = [...(q.order ? [q.order] : []), ...(table === 'metric_daily' ? ['source', 'metric'] : [])];
    for (;;) {
      const page = await data<unknown[]>({ op: 'list', table, eq: q.eq, gte: q.gte, order, ascending: q.ascending, from: rows.length, limit: q.limit ?? PAGE });
      rows.push(...page);
      if (q.limit || page.length < PAGE) return rows;
    }
  },
  insert: (table, row) => data({ op: 'insert', table, row }),
  async update(table, match, patch) {
    if (!(await data<unknown[]>({ op: 'update', table, match, patch })).length) throw new Error('Nothing was saved. Refresh the page and try again.');
  },
  async remove(table, id) { await data({ op: 'remove', table, id }); },
  rpc: (fn) => data({ op: 'call', fn }),
};

export const store: Store = isDemo ? demoStore : live;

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

export const api = <T,>(path: string, body: object = {}): Promise<T> => (isDemo ? demoApi(path, body) as Promise<T> : serverCall<T>(path, 'POST', body));

export type JarvisEvent = { type: 'start'; conversation_id: string } | { type: 'text'; text: string } | { type: 'tool'; name: string } | { type: 'done' } | { type: 'error'; error: string };

export async function askJarvis(conversationId: string | null, message: string, onEvent: (e: JarvisEvent) => void, signal: AbortSignal, spoken = false) {
  if (isDemo) return demoJarvis(conversationId, message, onEvent);
  const res = await send('jarvis', 'POST', { conversation_id: conversationId, message, spoken }, signal);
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
