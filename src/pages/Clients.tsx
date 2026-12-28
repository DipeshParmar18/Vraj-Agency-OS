import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { serviceName } from '../../shared/agents.js';
import { plural } from '../lib/format.js';
import { useClients } from '../lib/hooks.js';
import type { Client } from '../lib/types.js';
import { AgentIcon, Empty, Head, HealthBar, Loading, Notice, Tag, type Tone } from '../ui/bits.js';
import { ClientForm } from '../ui/forms.js';

const TONE: Record<Client['status'], Tone> = { onboarding: 'info', active: 'good', paused: 'warn', ended: '' };
export const StatusTag = ({ status }: { status: Client['status'] }) => <Tag tone={TONE[status]}>{status[0].toUpperCase() + status.slice(1)}</Tag>;

export function Clients() {
  const go = useNavigate();
  const { data, error } = useClients();
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const shown = data?.filter((c) => (!status || c.status === status) && `${c.name} ${c.industry}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <Head title="Clients" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add client</button>} />
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="search" aria-label="Search clients" placeholder="Search clients" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="onboarding">Onboarding</option><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : !shown ? <Loading /> : !shown.length ? <div className="panel"><Empty title={data!.length ? 'No client matches that search.' : 'No clients yet.'}>{!data!.length && 'Add one to give the AI team something to work on.'}</Empty></div> : (
        <div className="grid">{shown.map((c) => (
          <Link key={c.id} to={`/clients/${c.id}`} className="panel pad stack card">
            <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><span className="initials" aria-hidden>{c.name[0].toUpperCase()}</span><div style={{ flex: 1, minWidth: 0 }}><h2>{c.name}</h2><span className="muted small">{c.industry || 'No industry set'}</span></div><StatusTag status={c.status} /></div>
            <HealthBar health={c.health} />
            {c.insights[0] && <span className={`small ${c.insights[0].tone === 'bad' ? 'down' : 'muted'}`}>{c.insights[0].title}</span>}
            <div className="row between cardfoot"><div className="faces">{c.services.map((s) => <span key={s} title={serviceName(s)}><AgentIcon id={s} /><span className="sr">{serviceName(s)}</span></span>)}{!c.services.length && <span className="muted small">No services chosen</span>}</div><span className="muted small">{plural(c.openTasks, 'open task')}</span></div>
          </Link>
        ))}</div>
      )}
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(c) => go(`/clients/${c.id}/brief`)} />}
    </>
  );
}
