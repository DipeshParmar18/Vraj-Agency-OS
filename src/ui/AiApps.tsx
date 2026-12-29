import { Bot, Copy, Download, ExternalLink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { START_WORDS } from '../../shared/apps.js';
import { claudeLink, setupFile } from '../../shared/setup-file.js';
import { when } from '../lib/format.js';
import { isDemo, serverCall, useQuery, refresh } from '../lib/store.js';
import { attempt, Loading, Notice, Panel, sure } from './bits.js';

interface Links { address: string; apps: { id: string; name: string; created_at: string; last_used_at: string | null }[] }
const sample: Links = { address: 'https://your-app.vercel.app/mcp', apps: [] };

const Copyable = ({ text }: { text: string }) => (
  <span className="copyable"><code>{text}</code><button type="button" className="btn" onClick={() => attempt(() => navigator.clipboard.writeText(text), 'Copied')} aria-label={`Copy ${text}`}><Copy size={15} aria-hidden />Copy</button></span>
);
const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

const download = (address: string) => attempt(async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([setupFile(address)], { type: 'application/octet-stream' }));
  a.download = 'Set-up-Agency.cmd';
  a.click();
  URL.revokeObjectURL(a.href);
}, 'Downloaded');

const GUIDES: { id: string; name: string; about: string; steps: ReactNode[] }[] = [
  { id: 'claude', name: 'Claude', about: 'Works on every Claude plan. The free plan allows one custom connector.', steps: [
    <>Check the address, and press <b>Continue</b> or <b>Add</b>.</>,
    <>Press <b>Connect</b>, then <b>Allow</b> on the page that opens.</>,
    <>In a new Claude chat, type <b>{START_WORDS}</b>.</>,
  ] },
  { id: 'chatgpt', name: 'ChatGPT', about: 'Use the ChatGPT app on your computer. On the ChatGPT website, OpenAI offers this only on Business, Enterprise and Edu plans.', steps: [
    <>In the ChatGPT app, open <b>Settings</b>, then <b>MCP servers</b>, and choose <b>Add server</b>.</>,
    <>Type the name <b>Agency</b>, choose <b>Streamable HTTP</b>, and paste the address. Press <b>Save</b>, then <b>Restart</b>.</>,
    <>Press <b>Authenticate</b> next to it, then <b>Allow</b> on the page that opens.</>,
    <>In a new Codex chat there, type <b>{START_WORDS}</b>.</>,
  ] },
  { id: 'gemini', name: 'Gemini', about: 'The Gemini app allows this only in the US for now. Google Antigravity is a free Google app that runs on Gemini, so use that instead.', steps: [
    <>Install <Out to="https://antigravity.google">Google Antigravity</Out> and sign in with your Google account.</>,
    <>In its settings, open <b>MCP Servers</b>. Press <b>+</b>, then <b>Custom</b>, and paste the address. Press <b>Continue</b>, then <b>Add</b>.</>,
    <>Press <b>Authenticate</b>, then <b>Allow</b> on the page that opens. Copy the code you get, and paste it in Antigravity.</>,
    <>In a new chat there, type <b>{START_WORDS}</b>.</>,
  ] },
];

/** Connects the owner's own AI apps, so the agents work on the plans the owner already has. */
export function AiApps() {
  const { data, error } = useQuery<Links>(['app_links'], async () => (isDemo ? sample : serverCall<Links>('connect', 'GET')));
  const [id, setId] = useState('claude');
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const guide = GUIDES.find((g) => g.id === id)!;
  return (
    <Panel title="AI apps" icon={Bot}>
      {data.apps.length > 0 && <div className="list" style={{ borderBottom: '1px solid var(--line)' }}>{data.apps.map((a) => (
        <div key={a.id}><div className="grow"><b>{a.name}</b><span className="muted small">{a.last_used_at ? `Last used ${when(a.last_used_at)}` : 'Connected, not used yet'}</span></div>
          <button className="btn plain danger" onClick={() => { if (sure(`Disconnect ${a.name}? It can no longer open your agency.`)) void attempt(async () => { await serverCall('connect', 'DELETE', { id: a.id }); refresh('app_links'); }, 'Disconnected'); }}>Disconnect</button></div>
      ))}</div>}
      <div className="pad stack">
        <p>{data.apps.length ? <>To start work, open your app and type <b>{START_WORDS}</b>. You can connect more than one app.</> : 'Your agents can work through an AI app you already use, on your own plan. No AI key is needed. Pick one:'}</p>
        <div><div className="seg" role="group" aria-label="AI app">{GUIDES.map((g) => <button key={g.id} aria-pressed={g.id === id} onClick={() => setId(g.id)}>{g.name}</button>)}</div></div>
        <p className="muted small">{guide.about}</p>
        <ol className="howto">
          {id === 'claude'
            ? <li><span>Open the Claude form. It is already filled in.</span><a className="btn primary" style={{ marginTop: 6 }} href={claudeLink(data.address)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden />Connect Claude</a></li>
            : <li><span>Copy this address.</span><Copyable text={data.address} /></li>}
          {guide.steps.map((s, i) => <li key={`${id}${i}`}><span>{s}</span></li>)}
        </ol>
        <div className="stack">
          <p><b>One setup for all three.</b> On a Windows computer, this file adds your agency to the ChatGPT and Antigravity apps it finds, and opens the Claude form. You still press <b>Allow</b> once in each app.</p>
          <div><button type="button" className="btn" onClick={() => download(data.address)}><Download size={15} aria-hidden />Download setup for Windows</button></div>
          <p className="muted small">It downloads nothing else, holds no password or key, and keeps a copy of any settings it changes. Windows may ask before it opens the file, because it is not signed by a publisher.</p>
        </div>
        <p className="muted small">The app can read your agency and save drafts and leads. It cannot approve, send, or change invoices or settings. The work counts towards your plan's limits in that app.</p>
      </div>
    </Panel>
  );
}
