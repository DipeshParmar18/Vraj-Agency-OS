import type { SupabaseClient } from '@supabase/supabase-js';
import { AGENTS } from '../shared/agents.js';
import { aiReady } from './ai.js';
import { must } from './http.js';
import { syncSource, type SourceRow } from './sync.js';
import { enqueue, kickWorker } from './worker.js';

/** Once a day: refresh all data, then give the AI team its scheduled work. */
export async function runDaily(db: SupabaseClient, syncForMs = 200_000) {
  await db.from('oauth_states').delete().lt('expires_at', new Date().toISOString());
  await db.from('sign_ins').delete().lt('expires_at', new Date().toISOString());
  await db.from('login_attempts').delete().lt('at', new Date(Date.now() - 86_400_000).toISOString());

  const [settings, agents, clients] = await Promise.all([
    db.from('settings').select('*').single(), db.from('agent_settings').select('*'),
    db.from('clients').select('id, services').in('status', ['onboarding', 'active']),
  ]);
  const active = new Set(must(clients).map((c) => c.id));
  const sources = (must(await db.from('client_sources').select('*')) as SourceRow[]).filter((s) => active.has(s.client_id));
  const deadline = Date.now() + syncForMs;
  const queue = [...sources];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let s = queue.shift(); s && Date.now() < deadline; s = queue.shift()) await syncSource(db, s);
  }));

  const cfg = must(settings);
  let queued = 0;
  if (cfg.schedules_enabled && await aiReady(db)) {
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: cfg.timezone }).format(new Date()));
    // Jarvis goes last so the briefing can mention what the others are doing.
    for (const agent of [...AGENTS.slice(1), AGENTS[0]]) {
      const own = must(agents).find((a) => a.agent_id === agent.id);
      if (!own?.enabled || own.schedule === 'off' || (own.schedule === 'weekly' && agent.weekday !== weekday)) continue;
      const targets = agent.perClient ? must(clients).filter((c) => c.services.includes(agent.id)).map((c) => c.id as string) : [null];
      for (const client_id of targets) {
        try { await enqueue(db, { agent_id: agent.id, client_id, trigger: 'schedule' }); queued++; }
        catch (e) { console.error('schedule', agent.id, e instanceof Error ? e.message : e); }
      }
    }
    if (queued) await kickWorker();
  }
  return { synced: sources.length - queue.length, queued };
}
