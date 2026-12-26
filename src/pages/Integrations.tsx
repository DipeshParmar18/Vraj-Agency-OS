import { Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SOURCES, sourceById, type SourceId } from '../../shared/metrics.js';
import { when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { api, refresh, useQuery, useTable } from '../lib/store.js';
import type { ClientSource, Connection } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, Tag, toast, sure } from '../ui/bits.js';

const RESULT: Record<string, ['good' | 'bad', string]> = {
  connected: ['good', 'Google is connected to this client. Next, choose its accounts under Data sources.'],
  cancelled: ['bad', 'Google was not connected, because the request was cancelled.'],
  expired: ['bad', 'That sign-in took too long or was already used. Please try again.'],
  failed: ['bad', 'Google did not complete the connection. Check the client ID, secret and redirect address, then try again.'],
};
const reload = () => refresh('client_sources', 'connections', 'metric_daily', 'goals');

/** Shows how the Google sign-in went, once. */
function GoogleResult() {
  const [q, setQ] = useSearchParams();
  const [result] = useState(q.get('google'));
  useEffect(() => { if (q.has('google')) setQ({}, { replace: true }); }, [q, setQ]);
  return result && RESULT[result] ? <Notice tone={RESULT[result][0]}>{RESULT[result][1]}</Notice> : null;
}

/** Says which hosting settings are still needed, if any. */
function SetupNotice() {
  const setup = useQuery(['setup'], () => api<Record<string, boolean>>('sources', { action: 'status' }));
  const missing = Object.entries(setup.data ?? {}).filter(([k, ok]) => !ok && k !== 'CRON_SECRET').map(([k]) => k);
  return (
    <>
      {setup.error && <Notice tone="bad">{setup.error}</Notice>}
      {missing.length > 0 && <Notice tone="warn">Setup is not finished. To connect Google or Clarity, add these in your hosting settings, then deploy again: {missing.join(', ')}. You do this once for all clients. The README explains how.</Notice>}
      {setup.data?.CRON_SECRET === false && <Notice tone="warn">Data does not refresh by itself yet. Add CRON_SECRET, any long random text, in your hosting settings, then deploy again.</Notice>}
    </>
  );
}

/** Every client with what it has connected. The connections themselves are managed inside each client. */
export function Integrations() {
  const connections = useTable<Connection>('connections', { eq: { provider: 'google' }, order: 'created_at', ascending: true });
  const sources = useTable<ClientSource>('client_sources', { order: 'source', ascending: true });
  const { clients } = useClientNames();
  return (
    <>
      <Head title="Integrations">Each client has its own connections. Agents can read this data. They cannot change anything in these accounts.</Head>
      <GoogleResult />
      <SetupNotice />
      <Panel title="Clients">
        {!clients.length ? <Empty title="Add a client first."><Link className="btn" to="/clients">Go to clients</Link></Empty> : (
          <div className="list">{clients.map((c) => {
            const own = sources.data?.filter((s) => s.client_id === c.id) ?? [], google = connections.data?.filter((g) => g.client_id === c.id) ?? [];
            return (
              <div key={c.id} style={{ flexWrap: 'wrap' }}><div className="grow"><b>{c.name}</b><span className="muted small">{google.map((g) => g.label).join(', ') || 'No Google account'}</span></div>
                <div className="row" style={{ gap: 6 }}>{google.some((g) => g.status !== 'connected') && <Tag tone="bad">Reconnect Google</Tag>}{SOURCES.map((s) => { const on = own.find((o) => o.source === s.id); return on && <Tag key={s.id} tone={on.last_error ? 'bad' : 'good'}>{s.name}</Tag>; })}{!own.length && <span className="muted small">Nothing connected</span>}</div>
                <Link className="btn" to={`/clients/${c.id}/integrations`}>Manage</Link></div>
            );
          })}</div>
        )}
      </Panel>
    </>
  );
}

const connectGoogle = (clientId: string, connectionId?: string) => attempt(async () => { location.href = (await api<{ url: string }>('google-start', { client_id: clientId, connection_id: connectionId })).url; });

/** One client's own Google accounts and data sources. */
export function ClientIntegrations({ clientId }: { clientId: string }) {
  const google = useTable<Connection>('connections', { eq: { client_id: clientId, provider: 'google' }, order: 'created_at', ascending: true });
  return (
    <div className="stack" style={{ gap: 22 }}>
      <GoogleResult />
      <SetupNotice />
      <Panel title="Google accounts" actions={<button className={google.data?.length ? 'btn' : 'btn primary'} onClick={() => connectGoogle(clientId)}><Plus size={16} aria-hidden />{google.data?.length ? 'Add another' : 'Connect Google'}</button>}>
        {google.error ? <Notice tone="bad">{google.error}</Notice> : !google.data ? <Loading /> : !google.data.length ? <Empty title="No Google account is connected to this client.">One sign-in covers Google Ads, Search Console and GA4. Only this client uses it.</Empty> : (
          <div className="list">{google.data.map((c) => <div key={c.id} style={{ flexWrap: 'wrap' }}><div className="grow"><b>{c.label}</b><span className="muted small">Google Ads, Search Console, GA4</span></div>{c.status === 'connected' ? <Tag tone="good">Connected</Tag> : <button className="btn" onClick={() => connectGoogle(clientId, c.id)}>Reconnect</button>}
            <button className="btn plain danger" onClick={() => { if (sure(`Disconnect ${c.label} from this client? Its Google data stops syncing. Other clients are not affected.`)) void attempt(async () => { await api('sources', { action: 'disconnect', connection_id: c.id }); reload(); }, 'Disconnected'); }}>Disconnect</button></div>)}</div>
        )}
      </Panel>
      <Panel title="Data sources"><SourceList clientId={clientId} /></Panel>
    </div>
  );
}

/** The four data sources for one client, with connect, sync and remove. */
function SourceList({ clientId }: { clientId: string }) {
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
  const google = useTable<Connection>('connections', { eq: { client_id: clientId, provider: 'google' }, order: 'created_at', ascending: true });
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
      {!google.data ? <Loading /> : !google.data.length ? <Empty title="Connect a Google account to this client first."><button className="btn primary" onClick={() => connectGoogle(clientId)}>Connect Google</button></Empty> : (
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
