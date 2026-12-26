import { useEffect, useState, type ReactNode } from 'react';
import { Field, Form, Loading, Notice } from '../ui/bits.js';
import { supabase } from './store.js';

type State = 'loading' | 'signin' | 'code' | 'password' | 'denied' | 'ready' | 'offline';
const NAME = 'Vraj Digital Marketing Ai Agency';

/** Shows the app only to the signed-in owner. The database enforces the same rule by itself. */
export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(supabase ? 'loading' : 'ready');
  const [reset, setReset] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    let recovering = false;
    const check = async () => {
      const { data } = await sb.auth.getSession();
      if (!data.session) return setState('signin');
      const level = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (level.error) return setState('offline');
      if (level.data.nextLevel === 'aal2' && level.data.currentLevel !== 'aal2') return setState('code');
      if (recovering) return setState('password');
      const { data: owner, error } = await sb.rpc('is_owner');
      setState(error ? 'offline' : owner ? 'ready' : 'denied');
    };
    const { data } = sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') recovering = true;
      if (event === 'USER_UPDATED') recovering = false;
      // Supabase asks that no auth call runs inside this callback.
      if (event !== 'TOKEN_REFRESHED') setTimeout(() => check().catch(() => setState('offline')), 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (state === 'ready') return children;
  if (state === 'loading') return <Loading />;
  const sb = supabase!;
  return (
    <main className="gate"><div>
      <img src="/icon.svg" alt="" />
      <h1>{NAME}</h1>
      {state === 'signin' && !reset && (
        <Form submit="Sign in" extra={<button type="button" className="btn plain" onClick={() => setReset(true)}>Forgot password</button>}
          onSubmit={async (d) => { const { error } = await sb.auth.signInWithPassword({ email: d.email, password: d.password }); if (error) throw new Error(error.status === 400 ? 'That email and password do not match.' : error.message); }}>
          <Field label="Email"><input name="email" type="email" autoComplete="username" required autoFocus /></Field>
          <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
        </Form>
      )}
      {state === 'signin' && reset && <ResetForm onBack={() => setReset(false)} />}
      {state === 'code' && (
        <Form submit="Continue" extra={<button type="button" className="btn plain" onClick={() => sb.auth.signOut()}>Sign out</button>}
          onSubmit={async (d) => {
            const f = await sb.auth.mfa.listFactors();
            const factor = f.data?.totp[0];
            if (!factor) throw new Error('No authenticator app was found for this account.');
            const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: d.code });
            if (error) throw new Error('That code did not work. Enter the newest one.');
          }}>
          <Field label="Code from your authenticator app"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus /></Field>
        </Form>
      )}
      {state === 'password' && (
        <Form submit="Save password" onSubmit={async (d) => { const { error } = await sb.auth.updateUser({ password: d.password }); if (error) throw new Error(error.message); }}>
          <Field label="New password" hint="At least 12 characters."><input name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus /></Field>
        </Form>
      )}
      {state === 'denied' && <><Notice tone="bad">This account does not have access.</Notice><button className="btn" onClick={() => sb.auth.signOut()}>Sign out</button></>}
      {state === 'offline' && <><Notice tone="bad">The database could not be reached, or its setup is not finished.</Notice><button className="btn" onClick={() => location.reload()}>Try again</button></>}
    </div></main>
  );
}

function ResetForm({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState(false);
  const back = <button type="button" className="btn plain" onClick={onBack}>Back to sign in</button>;
  if (sent) return <><Notice tone="good">If that email has an account, a reset link is on its way.</Notice>{back}</>;
  return (
    <Form submit="Send reset link" extra={back} onSubmit={async (d) => { await supabase!.auth.resetPasswordForEmail(d.email, { redirectTo: location.origin }); setSent(true); }}>
      <Field label="Email"><input name="email" type="email" autoComplete="username" required autoFocus /></Field>
    </Form>
  );
}
