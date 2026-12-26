export type SourceId = 'google_ads' | 'gsc' | 'ga4' | 'clarity';
export type MetricFormat = 'int' | 'money' | 'decimal' | 'percent';
export interface MetricDef {
  key: string;
  label: string;
  format: MetricFormat;
  /** How daily values combine over a period. 'avg' values are plain daily averages. */
  combine: 'sum' | 'avg';
  lowerIsBetter?: boolean;
}

export const SOURCES: { id: SourceId; name: string; provider: 'google' | 'clarity'; metrics: MetricDef[] }[] = [
  { id: 'google_ads', name: 'Google Ads', provider: 'google', metrics: [
    { key: 'conversions', label: 'Conversions', format: 'decimal', combine: 'sum' },
    { key: 'cost', label: 'Spend', format: 'money', combine: 'sum' },
    { key: 'clicks', label: 'Clicks', format: 'int', combine: 'sum' },
    { key: 'conversion_value', label: 'Conversion value', format: 'money', combine: 'sum' },
  ] },
  { id: 'gsc', name: 'Search Console', provider: 'google', metrics: [
    { key: 'clicks', label: 'Search clicks', format: 'int', combine: 'sum' },
    { key: 'impressions', label: 'Impressions', format: 'int', combine: 'sum' },
    { key: 'position', label: 'Average position', format: 'decimal', combine: 'avg', lowerIsBetter: true },
  ] },
  { id: 'ga4', name: 'GA4', provider: 'google', metrics: [
    { key: 'sessions', label: 'Sessions', format: 'int', combine: 'sum' },
    { key: 'key_events', label: 'Key events', format: 'int', combine: 'sum' },
    { key: 'users', label: 'Daily users, added up', format: 'int', combine: 'sum' },
    { key: 'engagement_rate', label: 'Engagement rate', format: 'percent', combine: 'avg' },
  ] },
  { id: 'clarity', name: 'Microsoft Clarity', provider: 'clarity', metrics: [
    { key: 'sessions', label: 'Sessions', format: 'int', combine: 'sum' },
    { key: 'dead_clicks', label: 'Dead clicks', format: 'int', combine: 'sum', lowerIsBetter: true },
    { key: 'rage_clicks', label: 'Rage clicks', format: 'int', combine: 'sum', lowerIsBetter: true },
  ] },
];
export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);

export interface MetricRow { client_id: string; source: string; date: string; metric: string; value: number }

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const daysAgo = (n: number, from = new Date()) => isoDay(new Date(from.getTime() - n * 86_400_000));

/** Compares the latest `days` of data with the `days` before, ending at the newest day we have. */
export function compare(rows: MetricRow[], source: SourceId, days: number) {
  const own = rows.filter((r) => r.source === source);
  const end = own.reduce((m, r) => (r.date > m ? r.date : m), '');
  if (!end) return null;
  const endDate = new Date(end + 'T00:00:00Z');
  const start = daysAgo(days - 1, endDate);
  const prevStart = daysAgo(days * 2 - 1, endDate);
  return {
    from: start, to: end,
    metrics: sourceById(source)!.metrics.map((def) => {
      const mine = own.filter((r) => r.metric === def.key);
      const total = (list: MetricRow[]) => {
        if (!list.length) return null;
        const sum = list.reduce((s, r) => s + Number(r.value), 0);
        return def.combine === 'sum' ? sum : sum / list.length;
      };
      const current = total(mine.filter((r) => r.date >= start));
      const previous = total(mine.filter((r) => r.date >= prevStart && r.date < start));
      const change = current != null && previous ? (current - previous) / previous : null;
      return { ...def, current, previous, change };
    }),
  };
}
