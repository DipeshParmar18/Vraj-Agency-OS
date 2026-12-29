import { AlertTriangle, Bot, Check, Info, X, type LucideIcon } from 'lucide-react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useId, useRef, useState, useMemo, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { agentById } from '../../shared/agents.js';
import type { Health } from '../../shared/health.js';
import { isDemo } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import { Avatar } from './avatars.js';

export type Tone = '' | 'good' | 'warn' | 'bad' | 'info';
export const Tag = ({ tone = '', children }: { tone?: Tone; children: ReactNode }) => <span className={`tag ${tone}`}>{children}</span>;

export function Head({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  useEffect(() => { document.title = `${title} | Vraj Digital Marketing Ai Agency`; }, [title]);
  return <div className="head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="row">{actions}</div>}</div>;
}
export const Panel = ({ title, icon: Icon, actions, children }: { title: string; icon?: LucideIcon; actions?: ReactNode; children: ReactNode }) => (
  <section className="panel"><header><h2>{Icon && <Icon size={19} aria-hidden />}{title}</h2>{actions}</header>{children}</section>
);
/** A key figure. With `to` it opens the page behind the number. */
export function Stat({ label, value, note, tone = '', to }: { label: string; value: ReactNode; note?: string; tone?: Tone; to?: string }) {
  const body = <><span>{label}</span><strong className={`num ${tone}`}>{value}</strong>{note && <small>{note}</small>}</>;
  return to ? <Link to={to} className="panel stat">{body}</Link> : <div className="panel stat">{body}</div>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><b>{title}</b>{children}</div>;
export const Loading = () => <div className="empty" role="status">Loading</div>;
export function Notice({ tone = '', children }: { tone?: Tone; children: ReactNode }) {
  const Icon = tone === 'good' ? Check : tone === 'bad' || tone === 'warn' ? AlertTriangle : Info;
  return <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}><Icon size={17} aria-hidden /><div>{children}</div></div>;
}

/** An agent's picture: the owner's own, or the built-in one. */
export function AgentIcon({ id, large, picture }: { id: string; large?: boolean; picture?: string }) {
  const own = useTeam().picture(id), src = picture ?? own;
  return <span className={`agent ${large ? 'lg' : ''}`}>{src ? <img src={src} alt="" /> : agentById(id) ? <Avatar id={id} /> : <Bot size={18} aria-hidden />}</span>;
}

export const healthTone = (h: Health): Tone => (h.score == null ? '' : h.score >= 75 ? 'good' : h.score >= 50 ? 'warn' : 'bad');
export function HealthBar({ health }: { health: Health }) {
  const tone = healthTone(health);
  return (
    <div className="stack" style={{ gap: 7 }}>
      <div className="row between small"><span className="muted">Health</span><b className="num">{health.score == null ? health.label : `${health.score}/100, ${health.label}`}</b></div>
      <div className="bar"><i className={tone} style={{ width: `${health.score ?? 0}%` }} /></div>
    </div>
  );
}

marked.use({ gfm: true, breaks: true });
/** Agent text is untrusted: it is cleaned, and it can never load an image or run a script. */
export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false }), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'svg', 'video', 'audio'], FORBID_ATTR: ['style', 'class', 'id'] })
    .replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" '), [text]);
  const ref = useRef<HTMLDivElement>(null);
  // Text in a code box, such as a prompt for a picture, is there to be pasted somewhere else.
  useEffect(() => {
    for (const box of ref.current?.querySelectorAll('pre') ?? []) {
      if (box.previousElementSibling?.className === 'btn copybox') continue;
      const copy = Object.assign(document.createElement('button'), { type: 'button', className: 'btn copybox', textContent: 'Copy' });
      copy.onclick = () => navigator.clipboard.writeText((box.textContent ?? '').trim()).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Could not copy'; });
      box.before(copy);
    }
  }, [html]);
  return <div ref={ref} className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={label} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}>
      <div className="top"><h2 id={label}>{title}</h2><button className="btn plain icon" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <div className="in">{children}</div>
    </dialog>
  );
}

/** A form that shows its own errors and blocks double submits. */
export function Form({ onSubmit, submit, off, children, extra }: { onSubmit: (data: Record<string, string>, form: FormData) => Promise<void>; submit: string; off?: boolean; children: ReactNode; extra?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { await onSubmit(Object.fromEntries([...form].map(([k, v]) => [k, String(v).trim()])), form); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  return <form className="form" onSubmit={go}>{children}{error && <Notice tone="bad">{error}</Notice>}<div className="row"><button className="btn primary" disabled={busy || off}>{busy ? 'Working' : submit}</button>{extra}</div></form>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;

let show: (m: string) => void = () => {};
export const toast = (m: string) => show(m);
export function Toaster() {
  const [text, setText] = useState('');
  useEffect(() => {
    let t = 0;
    show = (m) => { setText(m); clearTimeout(t); t = window.setTimeout(() => setText(''), 5000); };
    return () => clearTimeout(t);
  }, []);
  return <div role="status">{text && <div className="toast">{text}</div>}</div>;
}
/** Asks before something is removed. The preview has nothing to lose, and its frame blocks browser questions. */
export const sure = (question: string) => isDemo || confirm(question);
/** Runs an action, then shows either the success text or the reason it failed. */
export async function attempt(fn: () => Promise<unknown>, ok?: string) {
  try { await fn(); if (ok) toast(ok); return true; } catch (e) { toast((e as Error).message); return false; }
}
