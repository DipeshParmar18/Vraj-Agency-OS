import { ExternalLink } from 'lucide-react';
import { CLAUDE_TASK } from '../../shared/apps.js';
import { api } from '../lib/store.js';
import { Field, Form } from './bits.js';

/** Lets the app start Claude by itself, with a token that can only start one scheduled task. */
export function ClaudeStart({ submit = 'Save and turn on', then }: { submit?: string; then?: () => Promise<unknown> }) {
  return (
    <ol className="howto">
      <li><span>Open your scheduled tasks in Claude, and open <b>{CLAUDE_TASK}</b>. In the menu next to its name, press <b>Edit</b>.</span>
        <a className="btn" style={{ marginTop: 6 }} href="https://claude.ai/code/routines" target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden />Open scheduled tasks</a></li>
      <li><span>Next to <b>Trigger</b>, press <b>+</b> and choose <b>API</b>. Then press <b>Generate token</b>.</span></li>
      <li><span>Copy the two values and paste them here.</span>
        {/* The whole app learns from the server that agents can start, so the page loads again. */}
        <Form submit={submit} onSubmit={async (d) => { await api('sources', { action: 'claude_run', url: d.url, token: d.token }); await then?.(); location.reload(); }}>
          <Field label="Fire URL"><input name="url" type="url" autoComplete="off" required maxLength={300} placeholder="https://api.anthropic.com/…/fire" /></Field>
          <Field label="Token" hint="You do this once. It can only start this one task. It is saved encrypted."><input name="token" type="password" autoComplete="off" required maxLength={500} /></Field>
        </Form></li>
    </ol>
  );
}
