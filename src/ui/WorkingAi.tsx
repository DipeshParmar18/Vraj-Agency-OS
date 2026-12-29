import { Bot, Copy, ExternalLink } from 'lucide-react';
import { Link } from 'react-router';
import { AI_APPS, appName, START_WORDS, startLink, type AppId } from '../../shared/apps.js';
import { isDemo, refresh, serverCall, store, useQuery } from '../lib/store.js';
import type { Settings } from '../lib/types.js';
import { attempt, Notice, Panel } from './bits.js';

export interface Links { address: string; working: AppId | null; apps: { id: string; app: AppId; name: string; created_at: string; last_used_at: string | null }[] }
const at = '2026-12-28T09:00:00Z';
const sample = async (): Promise<Links> => ({
  address: 'https://your-app.vercel.app/mcp', working: ((await store.list('settings')) as Settings[])[0].working_app ?? 'claude',
  apps: [{ id: '1', app: 'claude', name: 'Claude', created_at: at, last_used_at: at }, { id: '2', app: 'chatgpt', name: 'App on your computer', created_at: at, last_used_at: null }],
});
export const useLinks = () => useQuery<Links>(['app_links', 'settings'], () => (isDemo ? sample() : serverCall<Links>('connect', 'GET')));

const choose = (app: AppId) => attempt(async () => {
  await store.update('settings', { id: true }, { working_app: app });
  refresh('settings');
}, `${appName(app)} now does the agents' work`);

/** Chooses which connected AI app does the agents' work, and opens it with the start words typed in. */
export function WorkingAi() {
  const { data, error } = useLinks();
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return null;
  const { working } = data, link = working && startLink(working);
  return (
    <Panel title="Working AI" icon={Bot}>
      <div className="pad stack">
        <div className="working" role="group" aria-label="Working AI">{AI_APPS.map((a) => (data.apps.some((c) => c.app === a.id)
          ? <button key={a.id} type="button" aria-pressed={a.id === working} onClick={() => { if (a.id !== working) void choose(a.id); }}><b>{a.name}</b><span>{a.id === working ? 'Working now' : 'Connected. Press to switch'}</span></button>
          : <Link key={a.id} to={`/integrations?ai=${a.id}`}><b>{a.name}</b><span>Not connected. Connect</span></Link>))}</div>
        {working ? <>
          <div className="row">
            {link ? <a className="btn primary" href={link}><ExternalLink size={15} aria-hidden />Start work in {appName(working)}</a>
              : <button type="button" className="btn primary" onClick={() => attempt(() => navigator.clipboard.writeText(START_WORDS), 'Copied. Paste it in a new Antigravity chat')}><Copy size={15} aria-hidden />Copy the start words</button>}
          </div>
          <p className="muted small">{link ? 'This opens the app on your computer with the words typed in. Press send there. Or type' : 'Open Antigravity, and in a new chat, type'} <b>{START_WORDS}</b>{link && ' in a new chat yourself'}. Only {appName(working)} can start tasks now.</p>
        </> : <p className="muted small">Agents do not start on tasks yet. Connect one app first.</p>}
      </div>
    </Panel>
  );
}
