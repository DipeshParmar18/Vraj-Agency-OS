import type { SupabaseClient } from '@supabase/supabase-js';
import { claudeBusy, CLAUDE_BUSY_MS } from '../shared/tasks.js';
import { savedKey, storeKey } from './ai.js';
import { connectedApps, workingNow } from './app-links.js';
import { HttpError } from './env.js';
import { must } from './http.js';
import { readyTask } from './worker.js';

// Starts the owner's own scheduled task in Claude, which then works through the agency connector on the owner's plan.
// Docs: platform.claude.com/docs/en/api/claude-code/routines-fire. The call carries nothing about the agency:
// the run reads its tasks from list_tasks, under start_now.

export const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_\w{5,100}\/fire$/;
interface Saved { url: string; token: string }

/** True when Claude does the agents' work and can be started from here. */
export async function claudeStarts(db: SupabaseClient): Promise<boolean> {
  const [working, saved] = await Promise.all([workingNow(db), db.from('ai_keys').select('id').eq('id', 'claude').limit(1)]);
  return working === 'claude' && must(saved).length > 0;
}

/** Starts one run. Returns the address where the owner can watch it. */
async function fire({ url, token }: Saved): Promise<string> {
  const res = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01' },
  }).catch(() => { throw new HttpError(502, 'Claude did not answer. Try again in a minute.'); });
  if (!res.ok) {
    console.error('claude run', res.status, (await res.text()).slice(0, 300));
    throw new HttpError(res.status === 429 ? 429 : 502,
      res.status === 401 || res.status === 404 ? 'Claude did not accept the saved token. Make a new one and paste it in Integrations, Claude.'
        : res.status === 429 ? 'Claude is at its limit for now. Try again later.'
        : res.status === 400 || res.status === 403 ? 'Claude refused to start. Check that the scheduled task in Claude is switched on.'
        : 'Claude could not start. Try again in a minute.');
  }
  const link = (await res.json().catch(() => null))?.claude_code_session_url;
  return typeof link === 'string' && link.startsWith('https://claude.ai/') ? link : '';
}

/** Tries the token with one run, which only checks the connection when no task is waiting, and then saves it. */
export async function saveClaudeRun(db: SupabaseClient, saved: Saved) {
  if (!(await connectedApps(db)).some((a) => a.app === 'claude')) throw new HttpError(409, 'Connect Claude first, with the button above. Then paste the token.');
  await fire(saved);
  await storeKey(db, 'claude', JSON.stringify(saved));
  must(await db.from('settings').update({ working_app: 'claude' }).eq('id', true).select('id'));
}

/** Marks a task for Claude. Only one caller can win, so a task is never asked for twice. */
async function ask(db: SupabaseClient, id: string) {
  const task = await readyTask(db, id);
  const busy = new HttpError(409, 'Claude is already working on this task.');
  if (claudeBusy(task)) throw busy;
  must(await db.from('tasks').update({ claude_asked_at: null }).eq('id', id).lt('claude_asked_at', new Date(Date.now() - CLAUDE_BUSY_MS).toISOString()).select('id'));
  const won = must(await db.from('tasks').update({ status: 'in_progress', claude_asked_at: new Date().toISOString(), claude_taken: false, claude_url: '' })
    .eq('id', id).eq('status', task.status).is('claude_asked_at', null).select('id'));
  if (!won.length) throw busy;
}

/** Hands tasks to Claude with one run. If Claude cannot start, they go back to To do. */
export async function startInClaude(db: SupabaseClient, ids: string[]): Promise<{ id: string; reason: string }[]> {
  const saved = JSON.parse((await savedKey(db, 'claude'))!) as Saved;
  const asked: string[] = [], skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    try { await ask(db, id); asked.push(id); }
    catch (e) { if (!(e instanceof HttpError)) throw e; skipped.push({ id, reason: e.message }); }
  }
  if (!asked.length) return skipped;
  try {
    const claude_url = await fire(saved);
    must(await db.from('tasks').update({ claude_url }).in('id', asked).select('id'));
  } catch (e) {
    // An earlier run may have taken one in the meantime. That one stays with it.
    must(await db.from('tasks').update({ status: 'open' }).in('id', asked).eq('claude_taken', false).select('id'));
    throw e;
  }
  return skipped;
}
