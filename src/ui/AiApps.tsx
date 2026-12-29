import { Bot, Copy, Download, ExternalLink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { START_WORDS } from '../../shared/apps.js';
import { claudeLink, setupFile } from '../../shared/setup-file.js';
import { when } from '../lib/format.js';
import { api, serverCall, refresh } from '../lib/store.js';
import { useLinks, type Links } from './WorkingAi.js';
import { attempt, Field, Form, Loading, Notice, Panel, sure } from './bits.js';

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
  { id: 'gemini', name: 'Gemini', about: '', steps: [] },
  { id: 'antigravity', name: 'Antigravity', about: 'A free Google app for your computer that runs on Gemini, with a weekly limit.', steps: [
    <>Install <Out to="https://antigravity.google">Google Antigravity</Out> and sign in with your Google account.</>,
    <>In its settings, open <b>MCP Servers</b>. Press <b>+</b>, then <b>Custom</b>, and paste the address. Press <b>Continue</b>, then <b>Add</b>.</>,
    <>Press <b>Authenticate</b>, then <b>Allow</b> on the page that opens. Copy the code you get, and paste it in Antigravity.</>,
    <>In a new chat there, type <b>{START_WORDS}</b>.</>,
  ] },
];

/** Gemini on the owner's free key. It works inside this app, also outside the US. */
function GeminiKey({ gemini, groq }: { gemini: Links['gemini']; groq: boolean }) {
  const [again, setAgain] = useState(false);
  // The whole app learns from the server whether it has an AI, so the page loads again.
  if (gemini && !again) return (
    <div className="stack">
      <Notice tone="good">Gemini is connected. It can do your agents' tasks, and you can talk to Jarvis here in the app.</Notice>
      {gemini === 'saved' ? <div className="row"><button type="button" className="btn" onClick={() => setAgain(true)}>Change the key</button><button type="button" className="btn plain danger" onClick={() => { if (sure('Remove the Gemini key? Gemini stops working for your agents.')) void attempt(async () => { await api('sources', { action: 'remove_gemini_key' }); location.reload(); }); }}>Remove the key</button></div>
        : <p className="muted small">The key is GEMINI_API_KEY in your hosting settings. Change it there.</p>}
      <GroqKey connected={groq} />
    </div>
  );
  return (
    <div className="stack">
      <p className="muted small">Free, and it works in India. Gemini then works right here in your agency app, with no other app to open.</p>
      <ol className="howto">
        <li><span>Open <Out to="https://aistudio.google.com/api-keys">Google AI Studio</Out> and sign in with your Google account.</span></li>
        <li><span>Press <b>Create API key</b>, then copy the key. Do not turn on billing there, so it stays free.</span></li>
        <li><span>Paste the key here.</span>
          <Form submit="Connect Gemini" onSubmit={async (d) => { await api('sources', { action: 'gemini_key', key: d.key }); location.reload(); }}>
            <Field label="Gemini key" hint="It is tested, then saved encrypted. It is never shown again."><input name="key" type="password" autoComplete="off" required maxLength={300} /></Field>
          </Form></li>
      </ol>
      <Notice tone="warn">On the free plan, Google may use what Gemini reads and writes to improve its products, and people at Google may review it. Keep passwords, bank details and private client information out of briefs, notes and chats.</Notice>
      <p className="muted small">The Gemini app itself can connect to other apps only in the US for now.</p>
    </div>
  );
}

/** A second free key. It takes over while Gemini is at its limit. */
function GroqKey({ connected }: { connected: boolean }) {
  if (connected) return (
    <div className="stack">
      <Notice tone="good">Groq is connected as your free backup. It carries on when Gemini reaches its limit.</Notice>
      <div className="row"><button type="button" className="btn plain danger" onClick={() => { if (sure('Remove the Groq key?')) void attempt(async () => { await api('sources', { action: 'remove_groq_key' }); location.reload(); }); }}>Remove Groq</button></div>
    </div>
  );
  return (
    <details className="more"><summary>Add a free backup (you can skip this)</summary>
      <div className="stack">
        <p className="muted small">Groq carries on when Gemini reaches its free limit. Its own free limit is small, so it suits short tasks.</p>
        <ol className="howto">
          <li><span>Open <Out to="https://console.groq.com/keys">Groq</Out>, sign in, and create an API key. Stay on the free plan.</span></li>
          <li><span>Paste the key here.</span>
            <Form submit="Connect Groq" onSubmit={async (d) => { await api('sources', { action: 'groq_key', key: d.key }); location.reload(); }}>
              <Field label="Groq key" hint="It is tested, then saved encrypted. It is never shown again."><input name="key" type="password" autoComplete="off" required maxLength={300} /></Field>
            </Form></li>
        </ol>
      </div>
    </details>
  );
}

/** Connects the owner's own AI apps, so the agents work on the plans the owner already has. */
export function AiApps() {
  const { data, error } = useLinks();
  const [q, setQ] = useSearchParams();
  const id = GUIDES.find((g) => g.id === q.get('ai'))?.id ?? 'claude';
  const setId = (ai: string) => setQ({ ai }, { replace: true });
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const guide = GUIDES.find((g) => g.id === id)!;
  return (
    <Panel title="Connect your AI" icon={Bot}>
      {data.apps.length > 0 && <div className="list" style={{ borderBottom: '1px solid var(--line)' }}>{data.apps.map((a) => (
        <div key={a.id}><div className="grow"><b>{a.name}</b><span className="muted small">{a.last_used_at ? `Last used ${when(a.last_used_at)}` : 'Connected, not used yet'}</span></div>
          <button className="btn plain danger" onClick={() => { if (sure(`Disconnect ${a.name}? It can no longer open your agency.`)) void attempt(async () => { await serverCall('connect', 'DELETE', { id: a.id }); refresh('app_links'); }, 'Disconnected'); }}>Disconnect</button></div>
      ))}</div>}
      <div className="pad stack">
        <p>{data.apps.length ? 'Connect as many as you like, and switch between them above. Pick one to see its steps:' : 'Your agents can work through an AI you already use. Pick one:'}</p>
        <div><div className="seg" role="group" aria-label="AI app">{GUIDES.map((g) => <button key={g.id} aria-pressed={g.id === id} onClick={() => setId(g.id)}>{g.name}</button>)}</div></div>
        {id === 'gemini' ? <GeminiKey gemini={data.gemini} groq={data.groq} /> : <><p className="muted small">{guide.about}</p>
        <ol className="howto">
          {id === 'claude'
            ? <li><span>Open the Claude form. It is already filled in.</span><a className="btn primary" style={{ marginTop: 6 }} href={claudeLink(data.address)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden />Connect Claude</a></li>
            : <li><span>Copy this address.</span><Copyable text={data.address} /></li>}
          {guide.steps.map((s, i) => <li key={`${id}${i}`}><span>{s}</span></li>)}
        </ol>
        <div className="stack">
          <p><b>One setup for Claude, ChatGPT and Antigravity.</b> On a Windows computer, this file adds your agency to the ChatGPT and Antigravity apps it finds, and opens the Claude form. You still press <b>Allow</b> once in each app.</p>
          <div><button type="button" className="btn" onClick={() => download(data.address)}><Download size={15} aria-hidden />Download setup for Windows</button></div>
          <p className="muted small">It downloads nothing else, holds no password or key, and keeps a copy of any settings it changes. Windows may ask before it opens the file, because it is not signed by a publisher.</p>
        </div>
        <p className="muted small">The app can read your agency and save drafts and leads. It cannot approve, send, or change invoices or settings. The work counts towards your plan's limits in that app.</p></>}
      </div>
    </Panel>
  );
}
