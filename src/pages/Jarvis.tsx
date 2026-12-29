import { ArrowUp, Mic, Plus, Square, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAi, useApp } from '../lib/auth.js';
import { askJarvis, refresh, store, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Conversation, Message } from '../lib/types.js';
import { attempt, Markdown, Notice, sure } from '../ui/bits.js';

const DOING: Record<string, string> = {
  get_agency_overview: 'Looking across the agency', get_client: 'Reading the client file', get_performance: 'Checking the numbers', read_draft: 'Reading a draft',
  create_task: 'Adding a task', update_task: 'Updating a task', add_lead: 'Adding a lead', run_agent: 'Starting an agent',
  get_team_scorecards: 'Checking how the team is doing', set_agent: 'Changing an agent',
};
const STARTERS = ['What needs me today?', 'Which client is most at risk, and why?', 'Ask the SEO specialist to find quick wins for my newest client', 'Which leads should I follow up first?'];
type Line = Pick<Message, 'role' | 'content'>;

export function Jarvis() {
  const name = useTeam().agentName('jarvis');
  const ai = useAi(), app = useApp();
  const go = useNavigate(), location = useLocation();
  const chats = useTable<Conversation>('conversations', { order: 'created_at', limit: 40 });
  const [chat, setChat] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState('');
  const [doing, setDoing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRef<any>(null);

  useEffect(() => { document.title = 'Jarvis | Vraj Digital Marketing Ai Agency'; return () => { abort.current?.abort(); speechSynthesis?.cancel(); recorder.current?.abort(); }; }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines, doing]);
  // A question typed on the home page is asked once, then removed from the address history.
  useEffect(() => {
    const ask = (location.state as { ask?: string } | null)?.ask;
    if (ask) { go('/jarvis', { replace: true, state: null }); void send(ask); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (id: string | null) => {
    abort.current?.abort(); setError(''); setChat(id); setLines([]);
    if (id) await attempt(async () => setLines(await store.list('messages', { eq: { conversation_id: id }, order: 'created_at', ascending: true }) as Message[]));
  };

  async function send(text: string) {
    const message = text.trim();
    if (!message || abort.current) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setDraft(''); setError(''); setDoing('Thinking');
    setLines((l) => [...l, { role: 'user', content: message }]);
    let reply = '', id = chat;
    try {
      await askJarvis(chat, message, (e) => {
        if (ctl.signal.aborted) return;
        if (e.type === 'start') { id = e.conversation_id; setChat(id); refresh('conversations'); }
        if (e.type === 'tool') setDoing(DOING[e.name] ?? 'Working');
        if (e.type === 'text') { reply += e.text; setDoing(null); setLines((l) => (l.at(-1)?.role === 'assistant' ? [...l.slice(0, -1), { role: 'assistant', content: reply }] : [...l, { role: 'assistant', content: reply }])); }
        if (e.type === 'error') setError(e.error);
      }, ctl.signal);
      if (voice && reply && !ctl.signal.aborted) speechSynthesis.speak(new SpeechSynthesisUtterance(reply.replace(/[*#`|_>]/g, '').slice(0, 1500)));
    } catch (e) { if (!ctl.signal.aborted) setError((e as Error).message); }
    if (abort.current === ctl) { abort.current = null; setDoing(null); }
    refresh('agent_jobs', 'tasks', 'leads', 'agent_settings');
  }
  const stop = () => { abort.current?.abort(); abort.current = null; setDoing(null); speechSynthesis?.cancel(); };

  const Speech = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  const listen = () => {
    if (listening) return recorder.current?.stop();
    const r = new Speech();
    recorder.current = r;
    r.lang = navigator.language;
    r.onresult = (e: any) => setDraft((d) => `${d} ${e.results[0][0].transcript}`.trim());
    r.onend = () => setListening(false);
    r.onerror = (e: any) => { setListening(false); if (e.error === 'not-allowed') setError('Microphone access is blocked. Allow it in your browser to talk to Jarvis.'); };
    r.start(); setListening(true);
  };

  return (
    <div className="chat">
      <aside className="chats" aria-label="Chats">
        <button className="btn" onClick={() => open(null)}><Plus size={16} aria-hidden />New chat</button>
        {chats.data?.map((c) => <button key={c.id} className={`nav ${c.id === chat ? 'active' : ''}`} aria-current={c.id === chat} onClick={() => open(c.id)}><span>{c.title}</span></button>)}
      </aside>
      <section className="talk" aria-label={`Chat with ${name}`}>
        <div className="row between" style={{ paddingBottom: 10 }}>
          <div className="row"><span className={`orb sm ${doing ? 'busy' : ''}`} aria-hidden /><h1 style={{ fontSize: 19 }}>{name}</h1></div>
          <div className="row" style={{ gap: 2 }}>
            <button className="btn plain" aria-pressed={voice} onClick={() => { if (voice) speechSynthesis.cancel(); setVoice(!voice); }}>{voice ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}{voice ? 'Voice on' : 'Voice off'}</button>
            {chat && <button className="btn plain icon" aria-label="Delete this chat" onClick={() => { if (sure('Delete this chat?')) void attempt(async () => { await store.remove('conversations', chat); refresh('conversations'); await open(null); }, 'Chat deleted'); }}><Trash2 size={17} /></button>}
          </div>
        </div>
        <div className="log"><div aria-live="polite">
          {!lines.length && !doing && (
            <div className="hello stack"><span className="orb" aria-hidden /><h2 style={{ fontSize: 22 }}>{ai ? 'What should the team work on?' : app ? `Talk to ${name} in Claude` : `${name} is off for now`}</h2>
              {!ai && <p className="muted">{app ? 'This chat needs an AI key. Your Claude app can do the same: ask it about your clients, tasks and results there.' : <><Link to="/integrations">Connect your Claude app</Link> to talk about your clients, tasks and results there.</>}</p>}
              <div className="row" style={{ justifyContent: 'center', maxWidth: 620 }}>{ai && STARTERS.map((s) => <button key={s} className="btn" style={{ whiteSpace: 'normal' }} onClick={() => send(s)}>{s}</button>)}</div></div>
          )}
          {lines.map((l, i) => l.role === 'user' ? <div key={i} className="msg user">{l.content}</div> : <div key={i} className="msg assistant"><span className="orb sm" aria-hidden /><Markdown text={l.content} /></div>)}
          {doing && <div className="msg assistant muted"><span className="orb sm busy" aria-hidden /><span>{doing}</span></div>}
          {error && <Notice tone="bad">{error}</Notice>}
          <div ref={end} />
        </div></div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
          <textarea rows={1} aria-label={`Message to ${name}`} placeholder={`Message ${name}`} maxLength={8000} disabled={!ai} value={draft} onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} />
          {Speech && ai && <button type="button" className={`btn icon ${listening ? 'primary' : 'plain'}`} aria-label={listening ? 'Stop listening' : 'Speak'} title="Uses your browser's speech service" onClick={listen}><Mic size={18} /></button>}
          {abort.current ? <button type="button" className="btn icon" aria-label="Stop" onClick={stop}><Square size={16} /></button> : <button className="btn primary icon" aria-label="Send" disabled={!draft.trim()}><ArrowUp size={18} /></button>}
        </form>
      </section>
    </div>
  );
}
