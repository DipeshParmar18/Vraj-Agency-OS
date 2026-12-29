import { Bot, Copy } from 'lucide-react';
import { START_WORDS } from '../../shared/apps.js';
import { when } from '../lib/format.js';
import { isDemo, serverCall, useQuery, refresh } from '../lib/store.js';
import { attempt, Loading, Notice, Panel, sure } from './bits.js';

interface Links { address: string; apps: { id: string; name: string; created_at: string; last_used_at: string | null }[] }
const sample: Links = { address: 'https://your-app.vercel.app/mcp', apps: [] };

const Copyable = ({ text }: { text: string }) => (
  <span className="copyable"><code>{text}</code><button type="button" className="btn" onClick={() => attempt(() => navigator.clipboard.writeText(text), 'Copied')} aria-label={`Copy ${text}`}><Copy size={15} aria-hidden />Copy</button></span>
);

/** Connects the owner's own Claude app, so the agents work on the Claude plan the owner already has. */
export function ClaudeApp() {
  const { data, error } = useQuery<Links>(['app_links'], async () => (isDemo ? sample : serverCall<Links>('connect', 'GET')));
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const linked = data.apps.length > 0;
  return (
    <Panel title="Claude app" icon={Bot}>
      {linked && <div className="list">{data.apps.map((a) => (
        <div key={a.id}><div className="grow"><b>{a.name}</b><span className="muted small">{a.last_used_at ? `Last used ${when(a.last_used_at)}` : 'Connected, not used yet'}</span></div>
          <button className="btn plain danger" onClick={() => { if (sure(`Disconnect ${a.name}? It can no longer open your agency.`)) void attempt(async () => { await serverCall('connect', 'DELETE', { id: a.id }); refresh('app_links'); }, 'Disconnected'); }}>Disconnect</button></div>
      ))}</div>}
      <div className="pad stack">
        {linked ? <><p>To start work, open a new chat in the app and type:</p><Copyable text={START_WORDS} /></> : <>
          <p>Your agents can work through the Claude app, on the Claude plan you already have. No AI key is needed.</p>
          <ol className="howto">
            <li><span>Copy this address.</span><Copyable text={data.address} /></li>
            <li><span>Open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer">Connectors in Claude</a>. Choose <b>Add</b>, then <b>Add custom connector</b>, and paste the address.</span></li>
            <li><span>Press <b>Connect</b> there. This app opens and asks you to allow it.</span></li>
            <li><span>In a new Claude chat, type <b>{START_WORDS}</b>.</span></li>
          </ol>
        </>}
        <p className="muted small">Claude can read your agency and save drafts and leads. It cannot approve, send, or change invoices or settings. The work counts towards your Claude plan's usage limits.</p>
      </div>
    </Panel>
  );
}
