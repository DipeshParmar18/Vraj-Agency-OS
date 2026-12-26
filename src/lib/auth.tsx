import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Field, Form, Loading, Notice } from '../ui/bits.js';
import { isDemo, onSignedOut, serverCall } from './store.js';

const NAME = 'Vraj Digital Marketing Ai Agency';
interface Session { signed_in: boolean; missing: string[] }

/** Asks for the access password. The server checks it again on every request. */
export function Gate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const check = useCallback(() => {
    if (isDemo) return;
    setError('');
    serverCall<Session>('session', 'GET').then(setSession, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => { check(); return onSignedOut(() => setSession({ signed_in: false, missing: [] })); }, [check]);

  if (isDemo || session?.signed_in) return children;
  if (!session && !error) return <Loading />;
  return (
    <main className="gate"><div>
      <img src="/icon.svg" alt="" />
      <h1>{NAME}</h1>
      {error ? <><Notice tone="bad">{error}</Notice><button className="btn" onClick={check}>Try again</button></>
        : session!.missing.length ? <Notice tone="warn">Setup is not finished. Add these in your hosting settings, then deploy again: {session!.missing.join(', ')}. The README explains each one.</Notice>
        : (
          <Form submit="Open" onSubmit={async (d) => { await serverCall('session', 'POST', { password: d.password }); setSession({ signed_in: true, missing: [] }); }}>
            <Field label="Access password"><input name="password" type="password" autoComplete="current-password" required autoFocus /></Field>
          </Form>
        )}
    </div></main>
  );
}
