import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Field, Form, Loading, Notice } from '../ui/bits.js';
import { isDemo, onSignedOut, serverCall } from './store.js';

const NAME = 'Vraj Digital Marketing Ai Agency';
const MIN_PASSWORD = 12;
interface Session { signed_in: boolean; missing: string[]; ai: boolean; starts?: boolean; app?: boolean; email?: string }
type View = 'sign_in' | 'create' | 'forgot' | 'sent' | 'opened' | 'choose';

const Ai = createContext(true);
/** False while no AI is connected, so the agents cannot work. */
export const useAi = () => useContext(Ai);
const Starts = createContext(true);
/** True when a task that is given to an agent can start at once. */
export const useStarts = () => useContext(Starts);
const App = createContext(false);
/** True while the owner's AI app is connected, so work can be started there. */
export const useApp = () => useContext(App);
const Email = createContext('');
/** The email of the signed-in owner. */
export const useEmail = () => useContext(Email);

// A link from an email brings a one-time token after the #, or the reason it failed.
// It is taken out of the address at once, so it does not stay in the browser history.
const link = new URLSearchParams(isDemo || typeof location === 'undefined' ? '' : location.hash.slice(1));
const token = link.get('access_token'), broken = link.has('error');
if (token || broken) history.replaceState(null, '', '/');

// Supabase sends only 2 emails an hour, so the app waits between them. A reload does not reset the wait.
const WAIT_MS = 5 * 60_000;
const SENT = 'link-sent';
const lastSent = () => { try { return JSON.parse(sessionStorage.getItem(SENT) ?? 'null') as { email: string; at: number } | null; } catch { return null; } };

/** Emails a link, then counts down until the next one is allowed. */
function useLink() {
  const [last, setLast] = useState(lastSent);
  const [now, setNow] = useState(Date.now);
  const left = last ? Math.max(0, Math.ceil((last.at + WAIT_MS - now) / 1000)) : 0;
  useEffect(() => {
    if (!left) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [left > 0]);
  /** `password` is the one chosen at sign-up, or null when it was forgotten. */
  const send = async (email: string, password?: string | null) => {
    // The same address has to wait. A corrected one does not.
    const waiting = left > 0 && email.toLowerCase() === last!.email.toLowerCase();
    await serverCall('session', 'POST', { action: 'link', email, password, waiting });
    if (waiting) return;
    const sent = { email, at: Date.now() };
    try { sessionStorage.setItem(SENT, JSON.stringify(sent)); } catch { /* storage is blocked: the wait lasts until reload */ }
    setNow(sent.at); setLast(sent);
  };
  return { send, email: last?.email ?? '', left, clock: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` };
}

/** Finishes a sign-up with the password this browser chose. False if it has to be chosen now. Runs once, because the link works once. */
let finishing: Promise<boolean> | undefined;
const finish = () => finishing ??= serverCall<Session>('session', 'POST', { action: 'set_password', token }).then((s) => s.signed_in);

/** The new password, typed twice. */
function newPassword(f: FormData) {
  const password = String(f.get('password'));
  if (password !== f.get('again')) throw new Error('The two passwords are not the same.');
  return password;
}
const NewPassword = ({ hint = '', autoFocus = false }) => (
  <>
    <Field label="Password" hint={`At least ${MIN_PASSWORD} characters.${hint}`}><input name="password" type="password" autoComplete="new-password" required autoFocus={autoFocus} minLength={MIN_PASSWORD} maxLength={72} /></Field>
    <Field label="Password again"><input name="again" type="password" autoComplete="new-password" required maxLength={72} /></Field>
  </>
);

/** Asks for the owner's email and password. The server checks the session again on every request. */
export function Gate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>(token ? 'opened' : 'sign_in');
  const check = useCallback(() => {
    if (isDemo) return;
    setError('');
    serverCall<Session>('session', 'GET').then(setSession, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => { check(); return onSignedOut(() => { setView('sign_in'); setSession((s) => ({ missing: [], ai: s?.ai ?? true, signed_in: false })); }); }, [check]);

  if (isDemo || (session?.signed_in && view !== 'opened' && view !== 'choose')) return <Ai value={isDemo || session!.ai}><Starts value={isDemo || Boolean(session!.starts)}><App value={!isDemo && Boolean(session!.app)}><Email value={isDemo ? 'owner@example.com' : session!.email ?? ''}>{children}</Email></App></Starts></Ai>;
  if (!session && !error) return <Loading />;
  const enter = () => { setView('sign_in'); setSession((s) => ({ ...s!, signed_in: true })); check(); };
  return (
    <main className="gate"><div>
      <img src="/icon.svg" alt="" />
      <h1>{NAME}</h1>
      {error ? <><Notice tone="bad">{error}</Notice><button className="btn" onClick={check}>Try again</button></>
        : session!.missing.length ? <Notice tone="warn">Setup is not finished. Add these in your hosting settings, then deploy again: {session!.missing.join(', ')}. The README explains each one.</Notice>
        : <Account view={view} go={setView} enter={enter} />}
    </div></main>
  );
}

function Account({ view, go, enter }: { view: View; go: (v: View) => void; enter: () => void }) {
  const to = (v: View, text: string) => <button type="button" className="btn plain" onClick={() => go(v)}>{text}</button>;
  const mail = useLink();
  const [problem, setProblem] = useState('');
  useEffect(() => { if (view === 'opened') finish().then((done) => (done ? enter() : go('choose')), (e: Error) => { setProblem(e.message); go('choose'); }); }, [view]);
  const emailField = <Field label="Email"><input name="email" type="email" autoComplete="username" required autoFocus maxLength={320} /></Field>;

  if (view === 'opened') return <Loading />;
  if (view === 'sent') return (
    <>
      <Notice tone="good">If this email can use the app, a link is on its way to <b>{mail.email}</b>. Open it in this browser to finish. Check your spam folder too.</Notice>
      <Form submit={mail.left ? `Send again in ${mail.clock}` : 'Send the email again'} off={mail.left > 0} onSubmit={() => mail.send(mail.email)} extra={<>{to('create', 'Change email')}{to('sign_in', 'Back to sign in')}</>}>
        <p className="muted small">Only the newest link works, and only once. Supabase's free email service sends up to 2 emails an hour.</p>
      </Form>
    </>
  );
  if (view === 'choose') return (
    <Form key={view} submit="Save and open" onSubmit={async (d, f) => {
      await serverCall('session', 'POST', { action: 'set_password', token, password: newPassword(f) });
      enter();
    }} extra={to('forgot', 'Send a new link')}>
      {problem ? <Notice tone="warn">{problem}</Notice> : <p>Your email is confirmed. Choose the password you will sign in with.</p>}
      <NewPassword hint=" Other devices are signed out." autoFocus />
    </Form>
  );
  if (view === 'sign_in') return (
    <>
      {broken && <Notice tone="warn">That link has expired or was already used. Ask for a new one below.</Notice>}
      <Form key={view} submit="Sign in" onSubmit={async (d, f) => { await serverCall('session', 'POST', { action: 'sign_in', email: d.email, password: String(f.get('password')) }); enter(); }} extra={to('forgot', 'Forgot password?')}>
        {emailField}
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required maxLength={500} /></Field>
      </Form>
      <div className="row"><span className="muted">First time here?</span>{to('create', 'Create your account')}</div>
    </>
  );
  const creating = view === 'create';
  return (
    <Form key={view} submit={creating ? 'Create account' : 'Send the link'} onSubmit={async (d, f) => { await mail.send(d.email, creating ? newPassword(f) : null); go('sent'); }} extra={to('sign_in', 'Back to sign in')}>
      <p>{creating ? 'Use the email that owns this app. We send a link there to check that it is yours, and then you are in.' : 'We email you a link. Only that link lets you set a new password.'}</p>
      {emailField}
      {creating && <NewPassword />}
    </Form>
  );
}
