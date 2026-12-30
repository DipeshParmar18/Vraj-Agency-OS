import type { SupabaseClient } from '@supabase/supabase-js';
import { claudeQueued, claudeWorks } from '../shared/tasks.js';
import { workingNow } from './app-links.js';
import { HttpError } from './env.js';
import { must } from './http.js';
import { readyTask } from './worker.js';

// Claude cannot be called from here, so tasks wait in a queue. The owner's scheduled task in Claude looks at it every hour,
// through the agency connector: list_tasks shows the queue as start_now, and start_work takes a task off it.

/** True when Claude does the agents' work, so an assigned task goes to its queue. */
export const claudeStarts = async (db: SupabaseClient) => await workingNow(db) === 'claude';

/** Puts tasks in the queue. Says which ones could not go in, and why. */
export async function queueForClaude(db: SupabaseClient, ids: string[]): Promise<{ id: string; reason: string }[]> {
  const skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    try {
      const task = await readyTask(db, id);
      if (claudeWorks(task)) throw new HttpError(409, 'Claude is already working on this task.');
      if (!claudeQueued(task)) must(await db.from('tasks').update({ claude_asked_at: new Date().toISOString(), claude_taken: false }).eq('id', id).eq('status', task.status).select('id'));
    } catch (e) { if (!(e instanceof HttpError)) throw e; skipped.push({ id, reason: e.message }); }
  }
  return skipped;
}
