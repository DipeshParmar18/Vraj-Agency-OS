import { Bot, Copy, ExternalLink, Play } from 'lucide-react';
import { Link } from 'react-router';
import { AI_APPS, appName, START_WORDS, startLink, type AppId } from '../../shared/apps.js';
import { api, isDemo, refresh, serverCall, store, useQuery } from '../lib/store.js';
import type { Settings } from '../lib/types.js';
import { plural } from '../lib/format.js';
import { ClaudeStart } from './ClaudeStart.js';
import { KeyForm } from './KeyForm.js';
import { attempt, Notice, Panel, toast } from './bits.js';

export interface Links { address: string; working: AppId | null; gemini: 'saved' | 'hosting' | null; groq: boolean; claude_starts: boolean; apps: { id: string; app: AppId; name: string; created_at: string; last_used_at: string | null }[] }
const at = '2026-12-28T09:00:00Z';
const sample = async (): Promise<Links> => ({
  address: 'https://your-app.vercel.app/mcp', working: ((await store.list('settings')) as Settings[])[0].working_app ?? 'claude', gemini: 'saved', groq: false, claude_starts: true,
  apps: [{ id: '1', app: 'claude', name: 'Claude', created_at: at, last_used_at: at }, { id: '2', app: 'chatgpt', name: 'App on your computer', created_at: at, last_used_at: null }],
});
export const useLinks = () => useQuery<Links>(['app_links', 'settings'], () => (isDemo ? sample() : serverCall<Links>('connect', 'GET')));

const choose = (app: AppId) => attempt(async () => {
  await store.update('settings', { id: true }, { working_app: app });
  refresh('settings');
}, `${appName(app)} now does the agents' work`);

const startAll = () => attempt(async () => {
  const { started, skipped } = await api<{ started: number; skipped: { title: string; reason: string }[] }>('agents', { start_tasks: true });
  refresh('tasks', 'agent_jobs');
  const left = skipped[0] && `Not started: ${skipped[0].title}. ${skipped[0].reason}${skipped.length > 1 ? ` And ${skipped.length - 1} more.` : ''}`;
  toast([started ? `Started ${plural(started, 'task')}. Each one moves to Review when it is done.` : !left && 'No task in To do is given to an agent.', left].filter(Boolean).join(' '));
});

/** Chooses which connected AI app does the agents' work, and opens it with the start words typed in. */
export function WorkingAi({ connect }: { connect?: boolean }) {
  const { data, error } = useLinks();
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return null;
  const { working } = data, here = working === 'gemini' || (working === 'claude' && data.claude_starts), link = working && startLink(working);
  const choices = (
      <div className="pad stack">
        <div className="working" role="group" aria-label="Working AI">{AI_APPS.map((a) => ((a.id === 'gemini' ? data.gemini : data.apps.some((c) => c.app === a.id))
          ? <button key={a.id} type="button" aria-pressed={a.id === working} onClick={() => { if (a.id !== working) void choose(a.id); }}><b>{a.name}</b><span>{a.id === working ? 'Working now' : 'Connected. Press to switch'}</span></button>
          : <Link key={a.id} to={`/integrations?ai=${a.id}`}><b>{a.name}</b><span>Not connected. Connect</span></Link>))}</div>
        {working ? <>
          <div className="row">
            {here ? <button type="button" className="btn primary" onClick={startAll}><Play size={15} aria-hidden />Start work with {appName(working)}</button>
              : link ? <a className="btn primary" href={link}><ExternalLink size={15} aria-hidden />Start work in {appName(working)}</a>
              : <button type="button" className="btn primary" onClick={() => attempt(() => navigator.clipboard.writeText(START_WORDS), 'Copied. Paste it in a new Antigravity chat')}><Copy size={15} aria-hidden />Copy the start words</button>}
          </div>
          {working === 'claude' && here ? <p className="muted small">When you assign a task to an agent, Claude starts on it by itself, on your Claude plan. This button starts every other task in <b>To do</b> that is given to an agent. You can close this page.</p> : working === 'gemini' ? <p className="muted small">Gemini works here in your agency app, on every task in <b>To do</b> that is given to an agent. You can close this page while it works.</p> : <p className="muted small">{link ? 'This opens the app on your computer with the words typed in. Press send there. Or type' : 'Open Antigravity, and in a new chat, type'} <b>{START_WORDS}</b>{link && ' in a new chat yourself'}. Only {appName(working)} can start tasks now.</p>}
        </> : <p className="muted small">Agents do not start on tasks yet. Connect one AI first.</p>}
      </div>
  );
  // Claude is connected, so one step is left before it can start by itself.
  if (connect && !data.gemini && !data.claude_starts && data.apps.some((a) => a.app === 'claude')) return (
    <Panel title="Let your agents start by themselves" icon={Bot}>
      <div className="pad stack">
        <p>Do this once. Then assign a task to an agent, and Claude starts on it. You don't open Claude.</p>
        <ClaudeStart />
        <details className="more"><summary>Other ways to work</summary>{choices}</details>
      </div>
    </Panel>
  );
  // Without a key here, work would go to another app, which asks before each use of the agency.
  if (connect && !data.gemini && !data.claude_starts) return (
    <Panel title="Let your agents work here" icon={Bot}>
      <div className="pad stack">
        <p>Connect Gemini once, for free. Then press <b>Run</b> on a task, and the agent does it here. Claude does not open, and nothing asks for your permission in between.</p>
        <KeyForm />
        {data.apps.length > 0 && <details className="more"><summary>Work through {[...new Set(data.apps.map((a) => appName(a.app)))].join(' or ')} instead (it asks for permission)</summary>{choices}</details>}
      </div>
    </Panel>
  );
  return <Panel title="Working AI" icon={Bot}>{choices}</Panel>;
}
