import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Field, Form, Loading, Notice } from '../ui/bits.js';
import { isDemo, onSignedOut, serverCall } from './store.js';

const NAME = 'Vraj Digital Marketing Ai Agency';
const MIN_PASSWORD = 12;
interface Session { signed_in: boolean; missing: string[]; ai: boolean }
type View = 'sign_in' | 'create' | 'forgot' | 'sent' | 'choose';

const Ai = createContext(true);
/** False while no AI is connected, so the agents cannot work. */
export const useAi = () => useContext(Ai);

// A link from an email brings a one-time token after the #, or the reason it failed.
// It is taken out of the address at once, so it does not stay in the browser history.
const link = new URLSearchParams(isDemo ? '' : location.hash.slice(1));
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
  const send = async (email: string) => {
    await serverCall('session', 'POST', { action: 'link', email });
    const sent = { email, at: Date.now() };
    try { sessionStorage.setItem(SENT, JSON.stringify(sent)); } catch { /* storage is blocked: the wait lasts until reload */ }
    setNow(sent.at); setLast(sent);
  };
  return { send, email: last?.email ?? '', left, clock: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` };
}

/** Asks for the owner's email and password. The server checks the session again on every request. */
export function Gate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>(token ? 'choose' : 'sign_in');
  const check = useCallback(() => {
    if (isDemo) return;
    setError('');
    serverCall<Session>('session', 'GET').then(setSession, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => { check(); return onSignedOut(() => { setView('sign_in'); setSession((s) => ({ missing: [], ai: s?.ai ?? true, signed_in: false })); }); }, [check]);

  if (isDemo || (session?.signed_in && view !== 'choose')) return <Ai value={isDemo || session!.ai}>{children}</Ai>;
  if (!session && !error) return <Loading />;
  const enter = () => { setView('sign_in'); setSession((s) => ({ ...s!, signed_in: true })); };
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
  const emailField = <Field label="Email"><input name="email" type="email" autoComplete="username" required autoFocus maxLength={320} /></Field>;

  if (view === 'sent') return (
    <>
      <Notice tone="good">If this email can use the app, a link is on its way to <b>{mail.email}</b>. Open it to choose your password. Check your spam folder too.</Notice>
      <Form submit={mail.left ? `Send again in ${mail.clock}` : 'Send the email again'} off={mail.left > 0} onSubmit={() => mail.send(mail.email)} extra={<>{to('create', 'Change email')}{to('sign_in', 'Back to sign in')}</>}>
        <p className="muted small">Only the newest link works, and only once. Supabase's free email service sends up to 2 emails an hour.</p>
      </Form>
    </>
  );
  if (view === 'choose') return (
    <Form key={view} submit="Save and open" onSubmit={async (d, f) => {
      const password = String(f.get('password'));
      if (password !== f.get('again')) throw new Error('The two passwords are not the same.');
      await serverCall('session', 'POST', { action: 'set_password', token, password });
      enter();
    }} extra={to('forgot', 'Send a new link')}>
      <p>Your email is confirmed. Choose the password you will sign in with.</p>
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters. Other devices are signed out.`}><input name="password" type="password" autoComplete="new-password" required autoFocus minLength={MIN_PASSWORD} maxLength={72} /></Field>
      <Field label="New password again"><input name="again" type="password" autoComplete="new-password" required maxLength={72} /></Field>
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
  return (
    <Form key={view} submit={view === 'create' ? 'Confirm my email' : 'Send the link'} onSubmit={async (d) => {
      // The same address has to wait. A corrected one does not.
      if (!mail.left || d.email.toLowerCase() !== mail.email.toLowerCase()) await mail.send(d.email);
      go('sent');
    }} extra={to('sign_in', 'Back to sign in')}>
      <p>{view === 'create' ? 'Use the email that owns this app. We send a link there to confirm that it is yours, and you then choose your password.' : 'We email you a link. Only that link lets you set a new password.'}</p>
      {emailField}
    </Form>
  );
}
