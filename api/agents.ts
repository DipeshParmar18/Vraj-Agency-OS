import { z } from 'zod';
import { claudeStarts, queueForClaude } from '../server/claude-run.js';
import { workingNow } from '../server/app-links.js';
import { HttpError } from '../server/env.js';
import { handle, json, must, requireOwner } from '../server/http.js';
import { enqueue, kickWorker, runTask, startTasks, waitingTasks } from '../server/worker.js';

const Body = z.union([
  z.object({ start_tasks: z.literal(true) }),
  z.object({ task_id: z.string().uuid() }),
  z.object({ agent_id: z.string().max(40), client_id: z.string().uuid().nullable(), instruction: z.string().max(4000).default('') }),
  z.object({ revise: z.string().uuid(), feedback: z.string().min(3).max(4000) }),
]);

/** The owner starts an agent, or sends a draft back with changes. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Some details are missing or too long.');
  if ('start_tasks' in parsed.data || 'task_id' in parsed.data) {
    if (await claudeStarts(db)) {
      if ('task_id' in parsed.data) {
        const [no] = await queueForClaude(db, [parsed.data.task_id]);
        if (no) throw new HttpError(409, no.reason);
        return json({ started: 1, queued: true });
      }
      const tasks = await waitingTasks(db);
      const skipped = await queueForClaude(db, tasks.map((t) => t.id));
      return json({ started: tasks.length - skipped.length, queued: true, skipped: skipped.map((s) => ({ title: tasks.find((t) => t.id === s.id)!.title, reason: s.reason })) });
    }
  }
  if ('start_tasks' in parsed.data) {
    if (await workingNow(db) !== 'gemini') throw new HttpError(409, 'Choose Claude or Gemini as the working AI first.');
    const result = await startTasks(db);
    if (result.started) await kickWorker();
    return json(result);
  }
  let id: string;
  if ('task_id' in parsed.data) id = await runTask(db, parsed.data.task_id);
  else if ('revise' in parsed.data) {
    const { revise, feedback } = parsed.data;
    const item = must(await db.from('work_items').select('*').eq('id', revise).single());
    id = await enqueue(db, {
      agent_id: item.agent_id, client_id: item.client_id, trigger: 'revision',
      instruction: `The owner sent back your draft "${item.title}" and wants changes.\n\nOwner feedback: ${feedback}\n\nSave one improved draft that replaces it.${item.lead_id ? ` It is for lead_id ${item.lead_id}.` : ''}\n\nThe earlier draft:\n${String(item.content).slice(0, 20_000)}`,
    });
    must(await db.from('work_items').update({ status: 'rejected', feedback, decided_at: new Date().toISOString() }).eq('id', revise).select('id'));
  } else id = await enqueue(db, { ...parsed.data, trigger: 'owner' });
  await kickWorker();
  return json({ job_id: id });
});
