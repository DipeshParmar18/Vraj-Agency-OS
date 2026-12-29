import { z } from 'zod';
import { HttpError } from '../server/env.js';
import { handle, json, must, requireOwner } from '../server/http.js';
import { checkLeadSite } from '../server/site-check.js';
import { websiteReport } from '../server/website-report.js';

const Body = z.union([
  z.object({ lead_id: z.string().uuid(), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ client_id: z.string().uuid() }),
]);

/** Looks at the first page of a lead's website, or at the whole website of a client, for problems the agency can fix. */
export const POST = handle(async (request) => {
  const db = await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Choose a lead or a client to check.');
  const b = parsed.data;
  if ('lead_id' in b) await checkLeadSite(db, b.lead_id, b.today);
  else {
    const client = must(await db.from('clients').select('id, website').eq('id', b.client_id).limit(1))[0];
    if (!client) throw new HttpError(404, 'That client was not found.');
    await websiteReport(db, client);
  }
  return json({ ok: true });
});
