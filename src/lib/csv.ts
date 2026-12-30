import { verdict } from '../../shared/sales.js';
import type { Lead } from './types.js';

/** Quotes a cell. Text that a spreadsheet would run as a formula is kept as text, but a phone number may start with +. */
function cell(value: string | number | null | undefined) {
  const s = String(value ?? '');
  const safe = /^[=@\t\r-]/.test(s) || /^\+(?![\d\s().-]*$)/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** The leads as a file that Excel and Google Sheets open. */
export function leadsCsv(leads: Lead[]) {
  const rows = leads.map((l) => [l.company || l.name, l.company && l.company !== l.name ? l.name : '', l.city, l.phone, l.email, l.website, l.interest, l.score, verdict(l)?.label ?? 'Not scored', l.source_url, l.notes]);
  return `\uFEFF${[['Business', 'Contact', 'City', 'Phone', 'Email', 'Website', 'Service to offer', 'Score', 'Standing', 'Found on', 'Notes'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
