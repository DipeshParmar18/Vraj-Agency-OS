import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { agentById } from '../../shared/agents.js';
import { plural } from '../lib/format.js';
import { useClients } from '../lib/hooks.js';
import type { Client } from '../lib/types.js';
import { Empty, Head, HealthBar, Loading, Notice, Tag, type Tone } from '../ui/bits.js';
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
          <Link key={c.id} to={`/clients/${c.id}`} className="panel pad stack" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><div><h2>{c.name}</h2><span className="muted small">{c.industry || 'No industry set'}</span></div><StatusTag status={c.status} /></div>
            <HealthBar health={c.health} />
            <div className="row" style={{ gap: 6 }}>{c.services.map((s) => <Tag key={s}>{agentById(s)?.name}</Tag>)}</div>
            <span className="muted small">{plural(c.openTasks, 'open task')}, {plural(c.sources.length, 'data source')}</span>
          </Link>
        ))}</div>
      )}
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(c) => go(`/clients/${c.id}/brief`)} />}
    </>
  );
}
