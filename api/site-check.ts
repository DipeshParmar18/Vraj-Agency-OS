import { z } from 'zod';
import { HttpError } from '../server/env.js';
import { handle, json, requireOwner } from '../server/http.js';
import { checkLeadSite } from '../server/site-check.js';

const Body = z.object({ lead_id: z.string().uuid(), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** Looks at the first page of a lead's website for problems the agency can fix. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Choose a lead to check.');
  await checkLeadSite(db, parsed.data.lead_id, parsed.data.today);
  return json({ ok: true });
});
