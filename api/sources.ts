import { z } from 'zod';
import { removeKey, saveGeminiKey } from '../server/ai.js';
import { FIRE_URL, saveClaudeRun } from '../server/claude-run.js';
import { encrypt, storageKey } from '../server/crypto.js';
import { hasEnv, HttpError } from '../server/env.js';
import { accessToken, listAccounts, readSecret } from '../server/google.js';
import { saveGroqKey } from '../server/groq.js';
import { handle, json, must, requireOwner } from '../server/http.js';
import { syncSource, type SourceRow } from '../server/sync.js';

const id = z.string().uuid();
const google = z.enum(['google_ads', 'gsc', 'ga4']);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('accounts'), connection_id: id, source: google }),
  z.object({ action: z.literal('link'), client_id: id, connection_id: id, source: google, external_id: z.string().min(1).max(300), external_name: z.string().max(300), login_customer_id: z.string().regex(/^\d*$/).default('') }),
  z.object({ action: z.literal('link_clarity'), client_id: id, name: z.string().max(200), token: z.string().trim().min(20).max(5000) }),
  z.object({ action: z.literal('unlink'), source_id: id }),
  z.object({ action: z.literal('sync'), source_id: id }),
  z.object({ action: z.literal('disconnect'), connection_id: id }),
  z.object({ action: z.literal('gemini_key'), key: z.string().trim().regex(/^[\w.-]{20,300}$/, 'That does not look like a Gemini key. Copy the whole key, and paste it again.') }),
  z.object({ action: z.literal('remove_gemini_key') }),
  z.object({ action: z.literal('groq_key'), key: z.string().trim().regex(/^gsk_\w{20,300}$/, 'That does not look like a Groq key. It starts with gsk_. Copy the whole key, and paste it again.') }),
  z.object({ action: z.literal('remove_groq_key') }),
  z.object({ action: z.literal('claude_run'), url: z.string().trim().regex(FIRE_URL, 'That is not the Fire URL. It starts with https://api.anthropic.com and ends with /fire.'), token: z.string().trim().regex(/^sk-ant-[\w-]{20,400}$/, 'That does not look like the token. It starts with sk-ant-. Copy the whole token, and paste it again.') }),
  z.object({ action: z.literal('remove_claude_run') }),
]);

/** The messages above that help with a pasted value. */
const OWN_WORDS = /^That (does not look like|is not the Fire)/;

/** Everything about integrations. Tokens go in and never come back out. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, OWN_WORDS.test(parsed.error.issues[0]?.message ?? '') ? parsed.error.issues[0].message : 'Some details are missing or not valid.');
  const b = parsed.data;
  const sync = async (sourceId: string) => syncSource(db, must(await db.from('client_sources').select('*').eq('id', sourceId).single()) as SourceRow);

  switch (b.action) {
    case 'status': // says only whether each value is set
      return json(Object.fromEntries(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ENCRYPTION_KEY', 'CRON_SECRET'].map((k) => [k, hasEnv(k)])));
    case 'gemini_key': await saveGeminiKey(db, b.key);
      // Whoever connects Gemini wants the agents to work here, so work no longer goes to another app. The owner can switch back.
      must(await db.from('settings').update({ working_app: 'gemini' }).eq('id', true).select('id')); return json({ ok: true });
    case 'remove_gemini_key': await removeKey(db, 'gemini'); return json({ ok: true });
    case 'groq_key': await saveGroqKey(db, b.key); return json({ ok: true });
    case 'claude_run': await saveClaudeRun(db, { url: b.url, token: b.token }); return json({ ok: true });
    case 'remove_claude_run': await removeKey(db, 'claude'); return json({ ok: true });
    case 'remove_groq_key': await removeKey(db, 'groq'); return json({ ok: true });
    case 'accounts':
      return json({ accounts: await listAccounts(b.source, await accessToken(db, b.connection_id)) });
    case 'link': {
      if (b.source !== 'gsc' && !/^\d+$/.test(b.external_id)) throw new HttpError(400, 'That account ID is not valid.');
      const { action: _, ...row } = b;
      await clearOld(b.client_id, b.source);
      const s = must(await db.from('client_sources').insert(row).select('id').single());
      return json(await sync(s.id));
    }
    case 'link_clarity': {
      storageKey();
      await clearOld(b.client_id, 'clarity');
      const c = must(await db.from('connections').insert({ provider: 'clarity', label: b.name }).select('id').single());
      must(await db.from('connection_secrets').insert({ connection_id: c.id, ciphertext: encrypt(b.token, c.id) }).select('connection_id'));
      const s = must(await db.from('client_sources').insert({ client_id: b.client_id, connection_id: c.id, source: 'clarity', external_name: b.name }).select('id').single());
      return json(await sync(s.id));
    }
    case 'sync':
      return json(await sync(b.source_id));
    case 'unlink': {
      const s = must(await db.from('client_sources').select('client_id, source').eq('id', b.source_id).single());
      await clearOld(s.client_id, s.source);
      return json({ ok: true });
    }
    case 'disconnect': {
      const c = must(await db.from('connections').select('provider').eq('id', b.connection_id).single());
      if (c.provider === 'google') {
        // Ask Google to cancel the token too. The local copy is deleted either way.
        await readSecret(db, b.connection_id)
          .then((token) => fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10_000) }))
          .catch(() => console.error('Google revoke failed'));
      }
      must(await db.from('connections').delete().eq('id', b.connection_id).select('id'));
      return json({ ok: true });
    }
  }

  /** Removes the old link and its figures, so two accounts are never mixed. */
  async function clearOld(clientId: string, source: string) {
    const old = must(await db.from('client_sources').delete().eq('client_id', clientId).eq('source', source).select('connection_id'));
    if (source === 'clarity') for (const o of old) must(await db.from('connections').delete().eq('id', o.connection_id).select('id'));
    must(await db.from('metric_daily').delete().eq('client_id', clientId).eq('source', source));
    must(await db.from('source_snapshots').delete().eq('client_id', clientId).eq('source', source).select('source'));
  }
});
