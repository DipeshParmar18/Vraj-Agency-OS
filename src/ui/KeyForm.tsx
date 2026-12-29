import { ExternalLink } from 'lucide-react';
import { api } from '../lib/store.js';
import { Field, Form, Notice } from './bits.js';

/** Connects Gemini with one pasted key. The agents then work inside this app, with no other app to open or allow. */
export function KeyForm({ submit = 'Connect Gemini', then }: { submit?: string; then?: () => Promise<unknown> }) {
  return (
    <div className="stack">
      <ol className="howto">
        <li><span>Sign in with Google and press <b>Create API key</b>. Leave billing off, so it stays free.</span>
          <a className="btn" style={{ marginTop: 6 }} href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden />Get my free key</a></li>
        <li><span>Copy the key and paste it here.</span>
          {/* The whole app learns from the server whether it has an AI, so the page loads again. */}
          <Form submit={submit} onSubmit={async (d) => { await api('sources', { action: 'gemini_key', key: d.key }); await then?.(); location.reload(); }}>
            <Field label="Gemini key" hint="You do this once. It is tested, then saved encrypted."><input name="key" type="password" autoComplete="off" required maxLength={300} /></Field>
          </Form></li>
      </ol>
      <Notice tone="warn">On the free plan, Google may use what Gemini reads and writes to improve its products, and people at Google may review it. Keep passwords, bank details and private client information out of briefs, notes and chats.</Notice>
    </div>
  );
}
