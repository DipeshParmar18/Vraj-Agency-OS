import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { verdict } from '../../shared/sales.js';
import { leadsCsv } from '../lib/csv.js';
import type { Lead } from '../lib/types.js';
import { Standing } from '../pages/Sales.js';
import { Empty, Panel } from './bits.js';

const FILTERS = [
  ['all', 'All', () => true],
  ['qualified', 'Qualified', (l: Lead) => verdict(l)?.id === 'qualified'],
  ['nurture', 'Nurture', (l: Lead) => verdict(l)?.id === 'nurture'],
  ['email', 'Has email', (l: Lead) => Boolean(l.email)],
] as const;
const web = (url?: string) => (/^https?:/i.test(url ?? '') ? url : undefined);

/** Leads as one table, best score first, with contact details ready to use. */
export function LeadTable({ leads, title, file }: { leads: Lead[]; title: string; file: string }) {
  const [filter, setFilter] = useState<string>('all');
  const fits = FILTERS.find(([id]) => id === filter)![2];
  const rows = leads.filter(fits).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.company || a.name).localeCompare(b.company || b.name));
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([leadsCsv(rows)], { type: 'text/csv' }));
    a.download = `${file.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Panel title={title} actions={<button className="btn" disabled={!rows.length} onClick={save}><Download size={16} aria-hidden />Download for Excel</button>}>
      <div className="pad chips" role="group" aria-label="Show">{FILTERS.map(([id, label, fit]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <span className="num">{leads.filter(fit).length}</span></button>)}</div>
      {!rows.length ? <Empty title="No leads here." /> : (
        <div className="leadtable" tabIndex={0} role="region" aria-label={title}><table>
          <thead><tr><th>Business</th><th>Score</th><th>Phone</th><th>Email</th><th>Links</th></tr></thead>
          <tbody>{rows.map((l) => (
            <tr key={l.id}>
              <td><Link to={`/sales/leads/${l.id}`}><b>{l.company || l.name}</b></Link><span className="muted small">{[l.company && l.company !== l.name && l.name, l.city, l.interest].filter(Boolean).join(', ')}</span></td>
              <td><Standing lead={l} /></td>
              <td className="num">{l.phone ? <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a> : <span className="muted">None</span>}</td>
              <td>{l.email ? <a href={`mailto:${encodeURIComponent(l.email)}`}>{l.email}</a> : <span className="muted">None</span>}</td>
              <td><span className="row small">{web(l.website) && <a href={web(l.website)} target="_blank" rel="noopener noreferrer">Website</a>}{web(l.source_url) && <a href={web(l.source_url)} target="_blank" rel="noopener noreferrer">Source</a>}</span></td>
            </tr>))}</tbody>
        </table></div>)}
    </Panel>
  );
}
