import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { appFor } from '../../shared/apps.js';
import { serverCall } from '../lib/store.js';
import { Notice } from '../ui/bits.js';

/** Where an AI app sends the owner to allow it. Only a signed-in owner sees this page, and the server checks everything again. */
export function Allow() {
  const [q] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const back = q.get('redirect_uri') ?? '', app = appFor(back), name = app?.local ? 'an app on your computer' : app?.name;
  const allow = async () => {
    setBusy(true); setError('');
    try { location.href = (await serverCall<{ url: string }>('connect', 'POST', Object.fromEntries(q))).url; }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const refuse = () => {
    const to = new URL(back);
    to.searchParams.set('error', 'access_denied');
    if (q.has('state')) to.searchParams.set('state', q.get('state')!);
    to.searchParams.set('iss', location.origin);
    location.href = to.href;
  };
  return (
    <main className="gate"><div>
      <img src="/icon.svg" alt="" />
      {!name ? <Notice tone="bad">This request did not come from an app that can connect here. Start again from the app.</Notice> : <>
        <h1>Let {name} work for your agency?</h1>
        <div className="stack">
          <p>It can read your clients, tasks, leads, results, proposals and invoices, and save drafts, tasks and leads.</p>
          <p>It cannot approve work, send anything, or change invoices or settings.</p>
          <p className="muted small">{app!.local ? 'You go back to a program on this computer (127.0.0.1 or localhost). Its name cannot be checked, so allow this only if you just pressed Authenticate in the ChatGPT app.' : `You go back to ${new URL(back).hostname}. Allow this only if you just started it in your own ${name} account.`}</p>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="row"><button className="btn primary" disabled={busy} onClick={allow}>{busy ? 'Connecting' : 'Allow'}</button><button className="btn plain" disabled={busy} onClick={refuse}>Cancel</button></div>
      </>}
    </div></main>
  );
}
