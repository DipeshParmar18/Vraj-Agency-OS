import { Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SOURCES, sourceById, type SourceId } from '../../shared/metrics.js';
import { when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { api, refresh, useQuery, useTable } from '../lib/store.js';
import type { ClientSource, Connection } from '../lib/types.js';
import { AiApps } from '../ui/AiApps.js';
import { WorkingAi } from '../ui/WorkingAi.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, Tag, toast, sure } from '../ui/bits.js';

const RESULT: Record<string, ['good' | 'bad', string]> = {
  connected: ['good', 'Google is connected. Next, choose an account for each client.'],
  cancelled: ['bad', 'Google was not connected, because the request was cancelled.'],
  expired: ['bad', 'That sign-in took too long or was already used. Please try again.'],
  failed: ['bad', 'Google did not complete the connection. Check the client ID, secret and redirect address, then try again.'],
};
const reload = () => refresh('client_sources', 'connections', 'metric_daily', 'goals');

export function Integrations() {
  const [q, setQ] = useSearchParams();
  const [result] = useState(q.get('google'));
  useEffect(() => { if (q.has('google')) setQ({}, { replace: true }); }, [q, setQ]);
  const connections = useTable<Connection>('connections', { eq: { provider: 'google' }, order: 'created_at', ascending: true });
  const sources = useTable<ClientSource>('client_sources', { order: 'source', ascending: true });
  const setup = useQuery(['setup'], () => api<Record<string, boolean>>('sources', { action: 'status' }));
  const { clients } = useClientNames();
  const [adding, setAdding] = useState<string | null>(null);
  const missing = Object.entries(setup.data ?? {}).filter(([k, ok]) => !ok && k !== 'CRON_SECRET').map(([k]) => k);
  const connect = () => attempt(async () => { location.href = (await api<{ url: string }>('google-start')).url; });
  return (
    <>
      <Head title="Integrations">Agents can read this data. They cannot change anything in these accounts.</Head>
      {result && RESULT[result] && <Notice tone={RESULT[result][0]}>{RESULT[result][1]}</Notice>}
      {setup.error && <Notice tone="bad">{setup.error}</Notice>}
      {missing.length > 0 && <Notice tone="warn">Setup is not finished. To connect Google or Clarity, add these in your hosting settings, then deploy again: {missing.join(', ')}. The README explains how.</Notice>}
      {setup.data?.CRON_SECRET === false && <Notice tone="warn">Data does not refresh by itself yet. Add CRON_SECRET, any long random text, in your hosting settings, then deploy again.</Notice>}
      <WorkingAi />
      <AiApps />
      <Panel title="Google" actions={<button className="btn primary" onClick={connect}><Plus size={16} aria-hidden />Connect Google</button>}>
        {!connections.data ? <Loading /> : !connections.data.length ? <Empty title="No Google account is connected.">One sign-in covers Google Ads, Search Console and GA4.</Empty> : (
          <div className="list">{connections.data.map((c) => <div key={c.id}><div className="grow"><b>{c.label}</b><span className="muted small">Google Ads, Search Console, GA4</span></div>{c.status === 'connected' ? <Tag tone="good">Connected</Tag> : <button className="btn" onClick={connect}>Reconnect</button>}
            <button className="btn plain danger" onClick={() => { if (sure(`Disconnect ${c.label}? Every client that uses it stops syncing.`)) void attempt(async () => { await api('sources', { action: 'disconnect', connection_id: c.id }); reload(); }, 'Disconnected'); }}>Disconnect</button></div>)}</div>
        )}
      </Panel>
      <Panel title="Data for each client">
        {!clients.length ? <Empty title="Add a client first."><Link className="btn" to="/clients">Go to clients</Link></Empty> : (
          <div className="list">{clients.map((c) => { const own = sources.data?.filter((s) => s.client_id === c.id) ?? []; return (
            <div key={c.id} style={{ flexWrap: 'wrap' }}><div className="grow"><b>{c.name}</b></div><div className="row" style={{ gap: 6 }}>{SOURCES.map((s) => { const on = own.find((o) => o.source === s.id); return on && <Tag key={s.id} tone={on.last_error ? 'bad' : 'good'}>{s.name}</Tag>; })}{!own.length && <span className="muted small">Nothing connected</span>}</div><button className="btn" onClick={() => setAdding(c.id)}>Manage</button></div>); })}</div>
        )}
      </Panel>
      {adding && <Modal title={clients.find((c) => c.id === adding)?.name ?? 'Client'} onClose={() => setAdding(null)}><div style={{ margin: '0 -22px -22px' }}><SourceList clientId={adding} /></div></Modal>}
    </>
  );
}

/** The four data sources for one client, with connect, sync and remove. */
export function SourceList({ clientId }: { clientId: string }) {
  const own = useTable<ClientSource>('client_sources', { eq: { client_id: clientId }, order: 'source' });
  const [linking, setLinking] = useState<SourceId | null>(null);
  const [busy, setBusy] = useState('');
  if (!own.data) return <Loading />;
  const act = async (s: ClientSource, action: 'sync' | 'unlink') => {
    setBusy(s.id);
    await attempt(async () => { const r = await api<{ ok: boolean; error?: string }>('sources', { action, source_id: s.id }); reload(); toast(r.ok ? (action === 'sync' ? 'Data is up to date' : 'Removed') : r.error!); });
    setBusy('');
  };
  return (
    <div className="list">
      {SOURCES.map((src) => {
        const s = own.data!.find((x) => x.source === src.id);
        return (
          <div key={src.id} style={{ flexWrap: 'wrap' }}>
            <div className="grow"><b>{src.name}</b><span className="muted small">{!s ? 'Not connected' : `${s.external_name}, ${s.last_synced_at ? `synced ${when(s.last_synced_at)}` : 'not synced yet'}`}</span>{s?.last_error && <span className="small down" style={{ display: 'block' }}>{s.last_error}</span>}</div>
            {s ? <><button className="btn plain" disabled={busy === s.id} onClick={() => act(s, 'sync')}><RefreshCw size={15} aria-hidden />{busy === s.id ? 'Syncing' : 'Sync now'}</button><button className="btn plain danger" disabled={busy === s.id} onClick={() => { if (sure(`Remove ${src.name} from this client? Its saved figures are deleted.`)) void act(s, 'unlink'); }}>Remove</button></>
              : <button className="btn" onClick={() => setLinking(src.id)}>Connect</button>}
          </div>
        );
      })}
      {linking && <LinkSource clientId={clientId} source={linking} onClose={() => setLinking(null)} />}
    </div>
  );
}

function LinkSource({ clientId, source, onClose }: { clientId: string; source: SourceId; onClose: () => void }) {
  const name = sourceById(source)!.name;
  const google = useTable<Connection>('connections', { eq: { provider: 'google' }, order: 'created_at', ascending: true });
  const [account, setAccount] = useState('');
  const connection = account || google.data?.[0]?.id || '';
  const list = useQuery<{ accounts: { id: string; name: string; loginId?: string }[] } | null>(['accounts'], async () => (source !== 'clarity' && connection ? api('sources', { action: 'accounts', connection_id: connection, source }) : null), connection);
  const finish = (r: { ok: boolean; error?: string }) => { reload(); toast(r.ok ? `${name} is connected` : r.error!); onClose(); };
  if (source === 'clarity') return (
    <Modal title="Connect Microsoft Clarity" onClose={onClose}>
      <Form submit="Connect" onSubmit={async (d) => finish(await api('sources', { action: 'link_clarity', client_id: clientId, name: d.name, token: d.token }))}>
        <p className="muted">In Clarity, open the project, then Settings, Data Export, Generate new API token. Clarity only shares the last day of data at each sync, so history builds up from today.</p>
        <Field label="Project name"><input name="name" required /></Field>
        <Field label="API token" hint="Stored encrypted. It is never shown again."><input name="token" type="password" autoComplete="off" required minLength={20} /></Field>
      </Form>
    </Modal>
  );
  return (
    <Modal title={`Connect ${name}`} onClose={onClose}>
      {!google.data ? <Loading /> : !google.data.length ? <Empty title="Connect a Google account first."><Link className="btn primary" to="/integrations" onClick={onClose}>Open Integrations</Link></Empty> : (
        <div className="stack">
          {google.data.length > 1 && <Field label="Google account"><select value={connection} onChange={(e) => setAccount(e.target.value)}>{google.data.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></Field>}
          {list.error ? <Notice tone="bad">{list.error}</Notice> : !list.data ? <Loading /> : !list.data.accounts.length ? <Empty title={`This Google account cannot see any ${name} accounts.`}>Ask the client to give it access, then try again.</Empty> : (
            <Form submit="Connect and sync" onSubmit={async (d) => {
              const a = list.data!.accounts.find((x) => x.id === d.external_id)!;
              finish(await api('sources', { action: 'link', client_id: clientId, connection_id: connection, source, external_id: a.id, external_name: a.name, login_customer_id: a.loginId ?? '' }));
            }}><Field label="Account"><select name="external_id" required defaultValue=""><option value="" disabled>Choose an account</option>{list.data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{source !== 'gsc' && `, ${a.id}`}</option>)}</select></Field></Form>
          )}
        </div>
      )}
    </Modal>
  );
}
