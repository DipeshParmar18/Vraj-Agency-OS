import type { SupabaseClient } from '@supabase/supabase-js';
import { must } from './http.js';

interface Known { id: string; name: string; company: string; website: string; phone: string }
const PAGE = 1000;
/** Many businesses share these sites, so the address alone does not say that two leads are the same. */
const SHARED = /(^|\.)(facebook|instagram|linkedin|youtube|yelp|justdial|indiamart|wixsite|business\.site|linktr|google)\./;

const words = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const phoneKey = (s: string) => { const d = s.replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
function siteKey(s: string) {
  try { const host = new URL(s).hostname.toLowerCase().replace(/^www\./, ''); return SHARED.test(host) ? '' : host; } catch { return ''; }
}
const keys = (l: Omit<Known, 'id'>) => [
  words(l.company || l.name) && `name ${words(l.company || l.name)}`, siteKey(l.website) && `site ${siteKey(l.website)}`, phoneKey(l.phone) && `phone ${phoneKey(l.phone)}`,
].filter(Boolean) as string[];

/** Finds leads that are saved already, by name, website or phone number. */
export async function knownLeads(db: SupabaseClient) {
  const seen = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const rows = must(await db.from('leads').select('id, name, company, website, phone').order('id').range(from, from + PAGE - 1)) as Known[];
    for (const l of rows) for (const k of keys(l)) seen.add(k);
    if (rows.length < PAGE) break;
  }
  return {
    has: (l: Omit<Known, 'id'>) => keys(l).some((k) => seen.has(k)),
    add: (l: Omit<Known, 'id'>) => { for (const k of keys(l)) seen.add(k); },
  };
}
