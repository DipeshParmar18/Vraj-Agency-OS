import { ArrowUp, AudioLines, Mic, Plus, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAi, useApp } from '../lib/auth.js';
import { useClients } from '../lib/hooks.js';
import { needsYou } from '../lib/insights.js';
import { askJarvis, refresh, store, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Conversation, Message, WorkItem } from '../lib/types.js';
import { canListen, hush, listenOnce, speak } from '../lib/voice.js';
import { VOICE_LANGS } from '../../shared/voice.js';
import { attempt, Markdown, Notice, sure } from '../ui/bits.js';

const DOING: Record<string, string> = {
  get_agency_overview: 'Looking across the agency', get_client: 'Reading the client file', get_performance: 'Checking the numbers', read_draft: 'Reading a draft',
  create_task: 'Adding a task', update_task: 'Updating a task', add_lead: 'Adding a lead', run_agent: 'Starting an agent',
  get_team_scorecards: 'Checking how the team is doing', set_agent: 'Changing an agent',
};
const STARTERS = ['What needs me today?', 'Which client is most at risk, and why?', 'Ask the SEO specialist to find quick wins for my newest client', 'Which leads should I follow up first?'];
type Line = Pick<Message, 'role' | 'content'>;
const LANG = 'voice-language', QUIET_TURNS = 3;
const ENOUGH = /^(stop|bye|goodbye|bas|बस|બસ|रुको)[\s.!]*$/i;
const PHASES = { listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' };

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
  const [phase, setPhase] = useState<keyof typeof PHASES | null>(null);
  const [part, setPart] = useState('');
  const [note, setNote] = useState('');
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState(() => { try { return localStorage.getItem(LANG) ?? 'en-IN'; } catch { return 'en-IN'; } });
  const clients = useClients(), waiting = useTable<WorkItem>('work_items', { eq: { status: 'pending' } });
  const current = useRef<string | null>(null); // the open chat, for a talk that runs over many turns
  const talk = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRef<{ stop: () => void } | null>(null);

  useEffect(() => { document.title = 'Jarvis | Vraj Digital Marketing Ai Agency'; return () => { abort.current?.abort(); talk.current++; hush(); recorder.current?.stop(); }; }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines, doing]);
  // A question typed on the home page is asked once, then removed from the address history.
  useEffect(() => {
    current.current = null;
    const ask = (location.state as { ask?: string } | null)?.ask;
    if (ask) { go('/jarvis', { replace: true, state: null }); void send(ask); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (id: string | null) => {
    endTalk(); abort.current?.abort(); abort.current = null; setDoing(null); setError(''); current.current = id; setChat(id); setLines([]);
    if (id) await attempt(async () => setLines(await store.list('messages', { eq: { conversation_id: id }, order: 'created_at', ascending: true }) as Message[]));
  };

  /** Returns the whole reply, or nothing when it failed or was stopped. */
  async function send(text: string, spoken = false): Promise<string> {
    const message = text.trim();
    if (!message || abort.current) return '';
    const ctl = new AbortController();
    abort.current = ctl;
    setDraft(''); setError(''); setDoing('Thinking');
    setLines((l) => [...l, { role: 'user', content: message }]);
    let reply = '', failed = false;
    try {
      await askJarvis(current.current, message, (e) => {
        if (ctl.signal.aborted) return;
        if (e.type === 'start') { current.current = e.conversation_id; setChat(e.conversation_id); refresh('conversations'); }
        if (e.type === 'tool') setDoing(DOING[e.name] ?? 'Working');
        if (e.type === 'text') { reply += e.text; setDoing(null); setLines((l) => (l.at(-1)?.role === 'assistant' ? [...l.slice(0, -1), { role: 'assistant', content: reply }] : [...l, { role: 'assistant', content: reply }])); }
        if (e.type === 'error') { failed = true; setError(e.error); }
      }, ctl.signal, spoken);
    } catch (e) { failed = true; if (!ctl.signal.aborted) setError((e as Error).message); }
    if (abort.current === ctl) { abort.current = null; setDoing(null); }
    refresh('agent_jobs', 'tasks', 'leads', 'agent_settings');
    return failed || ctl.signal.aborted ? '' : reply;
  }
  const stop = () => { abort.current?.abort(); abort.current = null; setDoing(null); endTalk(); };

  const heardProblem = (p: 'blocked' | 'failed') => setError(p === 'blocked' ? `Microphone access is blocked. Allow it in your browser to talk to ${name}.` : 'Your browser could not understand speech just now. Check your connection, or use Chrome or Edge.');
  /** Writes what is said into the message box, to be checked and sent by hand. */
  const dictate = async () => {
    if (listening) return recorder.current?.stop();
    setListening(true); setError('');
    const before = draft, l = listenOnce(lang, (t) => setDraft(`${before} ${t}`.trim()));
    recorder.current = l;
    const heard = await l.heard;
    setListening(false);
    if ('problem' in heard) heardProblem(heard.problem);
  };

  function endTalk() { talk.current++; hush(); recorder.current?.stop(); setPhase(null); setPart(''); }
  /** A spoken conversation. The microphone is off while the reply is thought out and read aloud. */
  const startTalk = async () => {
    const mine = ++talk.current, on = () => talk.current === mine;
    setError(''); setNote('');
    for (let quiet = 0; on();) {
      setPhase('listening'); setPart('');
      const l = listenOnce(lang, (t) => { if (on()) setPart(t); });
      recorder.current = l;
      const heard = await l.heard;
      if (!on()) return;
      if ('problem' in heard) { heardProblem(heard.problem); break; }
      if (!heard.text) { if (++quiet < QUIET_TURNS) continue; setNote('I heard nothing, so the microphone is off. Press Talk to go on.'); break; }
      if (ENOUGH.test(heard.text)) break;
      quiet = 0;
      setPhase('thinking'); setPart('');
      let reply: string;
      if (ai) reply = await send(heard.text, true);
      else {
        reply = needsYou(clients.data ?? [], waiting.data ?? []);
        setLines((x) => [...x, { role: 'user', content: heard.text }, { role: 'assistant', content: reply }]);
      }
      if (!on()) return;
      if (!reply) break;
      setPhase('speaking');
      if (!(await speak(reply)) && on()) setNote('This computer has no voice for that language, so read the reply here.');
    }
    if (on()) endTalk();
  };
  const pickLang = (l: string) => { endTalk(); setLang(l); try { localStorage.setItem(LANG, l); } catch { /* storage is blocked: the choice lasts until reload */ } };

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
            {canListen() && <><select aria-label="Language to speak" value={lang} onChange={(e) => pickLang(e.target.value)} style={{ width: 'auto' }}>{VOICE_LANGS.map(([l, label]) => <option key={l} value={l}>{label}</option>)}</select>
              <button className={`btn ${phase ? '' : 'primary'}`} disabled={!phase && Boolean(doing)} onClick={() => (phase ? stop() : void startTalk())}>{phase ? <Square size={16} aria-hidden /> : <AudioLines size={17} aria-hidden />}{phase ? 'End talk' : 'Talk'}</button></>}
            {chat && <button className="btn plain icon" aria-label="Delete this chat" onClick={() => { if (sure('Delete this chat?')) void attempt(async () => { await store.remove('conversations', chat); refresh('conversations'); await open(null); }, 'Chat deleted'); }}><Trash2 size={17} /></button>}
          </div>
        </div>
        <div className="log"><div aria-live="polite">
          {!lines.length && !doing && (
            <div className="hello stack"><span className="orb" aria-hidden /><h2 style={{ fontSize: 22 }}>{ai ? 'What should the team work on?' : app ? `Talk to ${name} in your AI app` : `${name} is off for now`}</h2>
              {!ai && <p className="muted">{app ? 'This chat needs an AI key. Your AI app can do the same: ask it about your clients, tasks and results there.' : <><Link to="/integrations">Connect an AI app</Link> to talk about your clients, tasks and results there.</>}</p>}
              <div className="row" style={{ justifyContent: 'center', maxWidth: 620 }}>{ai && STARTERS.map((s) => <button key={s} className="btn" style={{ whiteSpace: 'normal' }} onClick={() => send(s)}>{s}</button>)}</div></div>
          )}
          {lines.map((l, i) => l.role === 'user' ? <div key={i} className="msg user">{l.content}</div> : <div key={i} className="msg assistant"><span className="orb sm" aria-hidden /><Markdown text={l.content} /></div>)}
          {doing && <div className="msg assistant muted"><span className="orb sm busy" aria-hidden /><span>{doing}</span></div>}
          {error && <Notice tone="bad">{error}</Notice>}
          {note && <Notice>{note}</Notice>}
          <div ref={end} />
        </div></div>
        {phase && <div className="talking" role="status"><span className="orb sm busy" aria-hidden /><div><b>{PHASES[phase]}</b><span>{phase === 'listening' ? part || 'Speak now. Say "stop" to end.' : phase === 'speaking' ? 'The microphone is off.' : ''}</span></div>
          {phase === 'speaking' && <button className="btn" onClick={hush}>Skip</button>}</div>}
        {canListen() && <p className="muted small mic">While you talk, your browser sends the sound to its own speech service: Google in Chrome, Microsoft in Edge.{!ai && ` Without an AI key, ${name} can only say what needs you today.`}</p>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
          <textarea rows={1} aria-label={`Message to ${name}`} placeholder={`Message ${name}`} maxLength={8000} disabled={!ai} value={draft} onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} />
          {canListen() && ai && !phase && <button type="button" className={`btn icon ${listening ? 'primary' : 'plain'}`} aria-label={listening ? 'Stop listening' : 'Speak instead of typing'} onClick={dictate}><Mic size={18} /></button>}
          {abort.current ? <button type="button" className="btn icon" aria-label="Stop" onClick={stop}><Square size={16} /></button> : <button className="btn primary icon" aria-label="Send" disabled={!draft.trim()}><ArrowUp size={18} /></button>}
        </form>
      </section>
    </div>
  );
}
