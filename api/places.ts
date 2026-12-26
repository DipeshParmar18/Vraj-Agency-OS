import { z } from 'zod';
import { HttpError } from '../server/env.js';
import { handle, json, requireOwner } from '../server/http.js';
import { findPlaces } from '../server/places.js';

const Body = z.object({ type: z.string().trim().min(2).max(60), city: z.string().trim().min(2).max(100) });

/** Searches a free public map for businesses. Nothing is saved until the owner picks some. */
export const POST = handle(async (request) => {
  await requireOwner(request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Enter a type of business and a city.');
  return json(await findPlaces(parsed.data.type, parsed.data.city));
});
