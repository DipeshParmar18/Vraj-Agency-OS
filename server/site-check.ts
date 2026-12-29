import type { SupabaseClient } from '@supabase/supabase-js';
import { noteCheck, type FindingId } from '../shared/sales.js';
import { HttpError } from './env.js';
import { must } from './http.js';
import { openPage, summarizeHtml } from './web-page.js';

const SOCIAL = /(^|\.)(facebook|instagram|linkedin|youtube|twitter|x|justdial|indiamart)\.com$/;
export const TRACKING = /googletagmanager\.com|google-analytics\.com|\bgtag\(|\bfbq\(|connect\.facebook\.net|clarity\.ms|plausible\.io|matomo/i;

const QUICK = /href\s*=\s*["']?(tel:|mailto:|https?:\/\/(wa\.me|api\.whatsapp\.com))/i;
/** A page made by scripts has little text in its code, so its content cannot be judged. */
export const isBuilt = (text: string, html: string) => text.length < 200 && /<script/i.test(html);
export const hasQuickContact = (forms: number, html: string) => forms > 0 || QUICK.test(html);

/** Problems that the page's own code shows. A page built by scripts has little text here, so its content is not judged. */
export function inspect(html: string): FindingId[] {
  const s = summarizeHtml(html), built = isBuilt(s.text, html);
  const found: [FindingId, boolean][] = [
    ['hidden', /\bnoindex\b/i.test(s.robots)], ['mobile', !s.has_mobile_viewport], ['contact', !built && !hasQuickContact(s.forms, html)],
    ['title', !s.title], ['description', !s.meta_description], ['heading', !built && !s.h1.length], ['tracking', !TRACKING.test(html)],
  ];
  return found.filter(([, is]) => is).map(([id]) => id);
}

const GONE = new Set(['ENOTFOUND', 'ENODATA']);
const NOT_SECURE = /^(ECONNREFUSED|EPROTO|ERR_TLS_.*|CERT_.*|DEPTH_ZERO_.*|SELF_SIGNED_.*|UNABLE_TO_.*)$/;

type First = Awaited<ReturnType<typeof openPage>>;
/** The first page of a website, or the reason why there is nothing to read. */
export async function openFirst(website: string): Promise<First | 'social' | 'down' | 'insecure'> {
  const u = new URL(website);
  if (SOCIAL.test(u.hostname)) return 'social';
  u.protocol = 'https:';
  let page;
  try { page = await openPage(u.href); }
  catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? '';
    if (GONE.has(code)) return 'down';
    if (NOT_SECURE.test(code)) return 'insecure';
    console.error('site check', code || (e as Error).message);
    throw new HttpError(422, 'That website could not be checked from here. Open it yourself, and write what you see in the notes.');
  }
  if ([404, 410, 500].includes(page.status)) return 'down';
  // Many sites turn away automated visitors. That says nothing about the site itself.
  if (page.status >= 400) throw new HttpError(422, 'That website does not allow automatic checks. Open it yourself, and write what you see in the notes.');
  return page;
}

export async function checkSite(website: string): Promise<FindingId[]> {
  const first = await openFirst(website);
  return typeof first === 'string' ? [first] : inspect(first.html);
}

/** Checks a lead's website and saves the result in its notes. */
export async function checkLeadSite(db: SupabaseClient, leadId: string, today: string) {
  const lead = must(await db.from('leads').select('website').eq('id', leadId).single());
  if (!lead.website) throw new HttpError(400, 'This lead has no website to check.');
  if (!URL.canParse(lead.website)) throw new HttpError(400, 'The website address is not valid. Edit the lead first.');
  const ids = await checkSite(lead.website);
  const { notes } = must(await db.from('leads').select('notes').eq('id', leadId).single()); // read again: the check can take a while
  must(await db.from('leads').update({ notes: noteCheck(notes, ids, today) }).eq('id', leadId).select('id').single());
  return { ids };
}
