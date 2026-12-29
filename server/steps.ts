import type { SupabaseClient } from '@supabase/supabase-js';

const MOST = 80;
const cut = (v: unknown) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return s.length > 90 ? `${s.slice(0, 89)}…` : s; };
const SOURCES: Record<string, string> = { google_ads: 'Google Ads', gsc: 'Search Console', ga4: 'Google Analytics', clarity: 'Clarity' };

/** One line for the owner about what the agent is doing. The input comes from the AI and is not checked yet. */
export function stepText(name: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  switch (name) {
    case 'get_client': return 'Reading the client brief';
    case 'get_performance': return `Reading the figures from ${SOURCES[String(i.source)] ?? 'the data source'}`;
    case 'read_web_page': return `Reading the page ${cut(i.url)}`;
    case 'check_website': return 'Checking the whole website';
    case 'list_leads': return 'Reading the leads already saved';
    case 'find_businesses': return `Searching the map: ${cut(i.type)} in ${cut(i.city)}`;
    case 'add_found_lead': return 'Saving a new lead';
    case 'check_lead_website': return 'Checking a lead\'s website';
    case 'score_lead': return 'Scoring a lead';
    case 'save_draft': return `Writing a draft: ${cut(i.title)}`;
    case 'improve_draft': return 'Improving a draft';
    case 'read_draft': return 'Reading a draft';
    default: return 'Looking through the agency';
  }
}

/** Saves the steps of a run while it works, one after another. A step that cannot be saved never stops the work. */
export function stepLog(db: SupabaseClient, jobId: string) {
  const steps: { at: string; text: string }[] = [];
  let saving: Promise<unknown> = Promise.resolve();
  return {
    add(text: string) {
      if (steps.length >= MOST) return;
      steps.push({ at: new Date().toISOString(), text });
      const now = [...steps];
      saving = saving.then(async () => { const { error } = await db.from('agent_jobs').update({ steps: now }).eq('id', jobId); if (error) console.error('steps', error.message); }).catch((e) => console.error('steps', e));
    },
    texts: () => steps.map((s) => s.text),
    saved: () => saving,
  };
}
