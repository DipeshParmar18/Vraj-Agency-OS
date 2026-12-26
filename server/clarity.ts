import { daysAgo } from '../shared/metrics.js';
import { HttpError } from './env.js';
import type { Pulled } from './google.js';

type Block = { metricName: string; information: Record<string, unknown>[] };

/** Clarity allows 10 requests per project per day; each sync uses 2. It only returns the last 1 to 3 days. */
async function insights(token: string, query: string): Promise<Block[]> {
  const res = await fetch(`https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=1${query}`, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401 || res.status === 403) throw new HttpError(409, 'Clarity did not accept the token. Create a new one in Clarity under Settings, Data Export.');
  if (res.status === 429) throw new HttpError(429, 'Clarity allows 10 requests a day for each project. Try again tomorrow.');
  if (!res.ok) throw new HttpError(502, `Clarity returned an error (status ${res.status}).`);
  return res.json() as Promise<Block[]>;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
export function clarityTotals(blocks: Block[]) {
  const sum = (metric: string, fields: string[]) => {
    const block = blocks.find((b) => squash(b.metricName).startsWith(metric));
    if (!block) return null;
    const values = block.information.map((row) => fields.map((f) => row[f]).find((v) => v != null)).filter((v) => v != null).map(Number).filter(Number.isFinite);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  return { sessions: sum('traffic', ['totalSessionCount']), dead_clicks: sum('deadclick', ['subTotal']), rage_clicks: sum('rageclick', ['subTotal']) };
}

export async function pullClarity(token: string): Promise<Pulled> {
  const [totals, pages] = [await insights(token, ''), await insights(token, '&dimension1=URL')];
  const date = daysAgo(1);
  return {
    daily: Object.entries(clarityTotals(totals)).filter((e): e is [string, number] => e[1] != null).map(([metric, value]) => ({ date, metric, value })),
    snapshot: { period: 'last 24 hours', totals, by_page: pages.map((b) => ({ metric: b.metricName, rows: b.information.slice(0, 25) })) },
  };
}
