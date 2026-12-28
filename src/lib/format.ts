import type { MetricFormat } from '../../shared/metrics.js';

let currency = 'INR';
export const setCurrency = (c: string) => { currency = c; };
const locale = () => (currency === 'INR' ? 'en-IN' : 'en-US');

export const money = (n: number) => new Intl.NumberFormat(locale(), { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
/** Money with paise when there are any, for proposals, invoices and payments. */
export const exact = (n: number, code = currency) => new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: code, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
export function metric(n: number | null, f: MetricFormat) {
  if (n == null) return 'No data';
  if (f === 'money') return money(n);
  if (f === 'percent') return `${(n * 100).toFixed(1)}%`;
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: f === 'decimal' ? 1 : 0 }).format(n);
}
export const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export function when(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) { const h = Math.round(min / 60); return `${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
  const d = Math.round(min / 1440);
  return d < 30 ? `${d} ${d === 1 ? 'day' : 'days'} ago` : day(iso);
}
/** Today in the owner's own time zone, not UTC. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
