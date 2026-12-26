import { Play, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { money, when } from '../lib/format.js';
import { useTable } from '../lib/store.js';
import type { Lead } from '../lib/types.js';
import { Head, Loading, Notice, Tag } from '../ui/bits.js';
import { FindBusinesses } from '../ui/FindBusinesses.js';
import { LeadForm, RunAgentForm, STAGES } from '../ui/forms.js';

export function Leads() {
  const { data, error } = useTable<Lead>('leads', { order: 'created_at' });
  const [open, setOpen] = useState<Lead | 'new' | 'run' | 'find' | null>(null);
  const live = data?.filter((l) => !['won', 'lost'].includes(l.stage)) ?? [];
  return (
    <>
      <Head title="Leads" actions={<><button className="btn" onClick={() => setOpen('run')}><Play size={16} aria-hidden />Run the Sales agent</button><button className="btn" disabled={!data} onClick={() => setOpen('find')}><Search size={16} aria-hidden />Find businesses</button><button className="btn primary" onClick={() => setOpen('new')}><Plus size={17} aria-hidden />Add lead</button></>}>
        {data && <span className="num">{money(live.reduce((s, l) => s + Number(l.value), 0))} in {live.length} open {live.length === 1 ? 'lead' : 'leads'}</span>}
      </Head>
      {error ? <Notice tone="bad">{error}</Notice> : !data ? <Loading /> : (
        <div className="board">{STAGES.map(([stage, label]) => {
          const mine = data.filter((l) => l.stage === stage);
          return <section key={stage} aria-label={label}><div className="row between"><h3>{label}</h3><span className="muted num small">{mine.length}</span></div>
            {mine.map((l) => <button key={l.id} className="lead" onClick={() => setOpen(l)}><b>{l.name}</b><span className="muted small">{[l.company, l.interest].filter(Boolean).join(', ') || 'No details yet'}</span><div className="row between small"><span className="num">{money(l.value)}</span>{l.score != null ? <Tag tone={l.score >= 70 ? 'good' : l.score >= 40 ? 'warn' : ''}>Score {l.score}</Tag> : <span className="muted">{when(l.created_at)}</span>}</div>{l.score_reason && <span className="muted small">{l.score_reason}</span>}</button>)}
          </section>;
        })}</div>
      )}
      {open === 'run' ? <RunAgentForm agentId="sales" onClose={() => setOpen(null)} /> : open === 'find' ? <FindBusinesses leads={data ?? []} onClose={() => setOpen(null)} /> : open && <LeadForm lead={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  );
}
