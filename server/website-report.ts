import type { SupabaseClient } from '@supabase/supabase-js';
import { PROBLEM_IDS, PROBLEMS, type PageRow, type ProblemId, type WebsiteReport } from '../shared/website.js';
import { HttpError } from './env.js';
import { must } from './http.js';
import { hasQuickContact, isBuilt, openFirst, TRACKING } from './site-check.js';
import { httpLeadsTo, openFile, summarizeHtml, type Opened } from './web-page.js';

const PAGES = 15, AT_ONCE = 3, TIME = 45_000, SLOW = 2.5, FRESH = 24 * 3_600_000;
const AI_SEARCH = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Claude-SearchBot'];
const FILES = /\.(jpe?g|png|webp|gif|svg|avif|ico|pdf|zip|mp4|css|js|xml|json|txt|docx?|xlsx?)$/i;
const PRIVATE = /\/(wp-admin|wp-login|cart|checkout|my-account|account|log-?in|sign[-_]?in|sign[-_]?up|register|logout|feed)(\/|$|\.)/i;

/** Reads robots.txt the way search engines do: the group for this bot, or the one for everyone, and the longest rule wins. */
export function robotsAllows(robots: string, bot: string, path: string): boolean {
  const groups: { bots: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let naming = false;
  for (const line of robots.split(/\r?\n/)) {
    const [, key, value] = line.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/) ?? [];
    if (!key) continue;
    if (/^user-agent$/i.test(key)) {
      if (!naming) groups.push({ bots: [], rules: [] });
      groups.at(-1)!.bots.push(value.toLowerCase()); naming = true;
    } else if (/^(dis)?allow$/i.test(key)) {
      naming = false;
      if (value) groups.at(-1)?.rules.push({ allow: /^allow$/i.test(key), path: value });
    }
  }
  const own = groups.filter((g) => g.bots.includes(bot.toLowerCase()));
  const fits = (rule: string) => {
    // Matched piece by piece, not as a pattern, so a strange robots.txt cannot make this slow.
    const end = rule.endsWith('$'), parts = (end ? rule.slice(0, -1) : rule).split('*');
    if (!path.startsWith(parts[0])) return false;
    let at = parts[0].length;
    for (const [i, part] of parts.slice(1).entries()) {
      const last = end && i === parts.length - 2, found = last ? path.length - part.length : path.indexOf(part, at);
      if (found < at || (last && !path.endsWith(part))) return false;
      at = found + part.length;
    }
    return !end || at === path.length;
  };
  const hits = (own.length ? own : groups.filter((g) => g.bots.includes('*'))).flatMap((g) => g.rules).filter((r) => fits(r.path));
  const best = hits.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return best?.allow ?? true;
}

const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)].map((m) => m[1].replaceAll('&amp;', '&'));

export interface Reach { open: (url: string, website: string) => Promise<Opened>; http: (host: string) => Promise<string | null> }

/** Reads robots.txt, the sitemap and up to 15 pages of one website. It only reports what it saw. */
export async function readWebsite(website: string, first: { url: string; html: string }, reach: Reach = { open: openFile, http: httpLeadsTo }): Promise<WebsiteReport> {
  const started = Date.now(), home = new URL(first.url), site = home.origin;
  const open = (url: string) => reach.open(url, site).catch(() => null);
  const [robotsFile, http, wrong, front] = await Promise.all([open(`${site}/robots.txt`), reach.http(home.hostname), open(`${site}/no-such-page-${Date.now()}`), open(home.href)]);
  const robots = robotsFile?.status === 200 && !/<html/i.test(robotsFile.body) ? robotsFile.body : '';

  // The sitemap that robots.txt names comes first, then the usual places.
  let sitemap: WebsiteReport['sitemap'] = null, listed: string[] = [];
  const named = [...robots.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]).slice(0, 3);
  for (const url of [...named, `${site}/sitemap.xml`, `${site}/sitemap_index.xml`, `${site}/wp-sitemap.xml`]) {
    if (Date.now() - started > TIME / 2) break;
    const map = await open(url);
    if (map?.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(map.body)) continue;
    listed = locs(map.body);
    if (/<sitemapindex\b/i.test(map.body)) listed = (await Promise.all(listed.slice(0, 4).map(open))).flatMap((m) => (m?.status === 200 ? locs(m.body) : []));
    sitemap = { url, pages: listed.length };
    break;
  }

  const seen = new Set<string>();
  const add = (link: string) => {
    if (!URL.canParse(link, home.href)) return;
    const u = new URL(link, home.href);
    if (u.host.replace(/^www\./, '') !== home.host.replace(/^www\./, '') || !/^https?:$/.test(u.protocol) || u.search || FILES.test(u.pathname) || PRIVATE.test(u.pathname)) return;
    const path = u.pathname.replace(/(.)\/$/, '$1'); // with and without a final slash is one page
    if (path !== home.pathname.replace(/(.)\/$/, '$1') && !seen.has(path) && robotsAllows(robots, 'AgencySiteReview', u.pathname)) { seen.add(path); queue.push(`${site}${u.pathname}`); }
  };
  const queue: string[] = [];
  for (const link of [...summarizeHtml(first.html).links, ...listed]) add(link);

  const found = new Map<ProblemId, Set<string>>();
  const note = (id: ProblemId, where = '') => { if (!found.has(id)) found.set(id, new Set()); if (where) found.get(id)!.add(where); };
  const pages: PageRow[] = [], titles = new Map<string, string[]>(), descriptions = new Map<string, string[]>(), read = new Set<string>();
  let schema = false, scripts = 0, refused = 0, silent = 0;

  const judge = (page: Opened) => {
    const path = new URL(page.url).pathname;
    if (read.has(path)) return; // two addresses can lead to the same page
    read.add(path);
    const seconds = Math.round(page.ms / 100) / 10;
    if ([404, 410].includes(page.status) || (page.status >= 500 && page.status !== 503)) { note('broken', path); pages.push({ path, status: page.status, seconds, title: '', description: '', words: 0 }); return; }
    if (page.status >= 400) { refused++; return; }
    if (!/html/i.test(page.type)) return;
    const s = summarizeHtml(page.body), built = isBuilt(s.text, page.body), words = s.text.split(' ').filter(Boolean).length;
    pages.push({ path, status: page.status, seconds, title: s.title.slice(0, 200), description: s.meta_description.slice(0, 300), words });
    if (built) scripts++;
    schema ||= s.schema_types.length > 0 || /\bitemtype\s*=/i.test(page.body);
    if (/\b(noindex|none)\b/i.test(`${s.robots} ${page.robots}`)) note('noindex', path);
    if (!s.has_mobile_viewport) note('mobile', path);
    if (s.images_without_alt) note('alt', path);
    if (seconds > SLOW) note('slow', path);
    if (!s.title) note('no_title', path); else { titles.set(s.title, [...titles.get(s.title) ?? [], path]); if (s.title.length > 65) note('long_title', path); }
    if (!s.meta_description) note('no_description', path); else descriptions.set(s.meta_description, [...descriptions.get(s.meta_description) ?? [], path]);
    if (!built && !s.h1.length) note('no_heading', path);
    if (!built && words < 150) note('thin', path);
    if (path === home.pathname) {
      if (!built && !hasQuickContact(s.forms, page.body)) note('contact');
      if (!TRACKING.test(page.body)) note('tracking');
    }
  };
  judge(front?.status === 200 ? front : { url: home.href, status: 200, type: 'text/html', robots: '', body: first.html, ms: 0 });
  const next = queue.slice(0, PAGES - 1);
  let done = 0;
  for (; done < next.length && Date.now() - started < TIME; done += AT_ONCE) {
    for (const page of await Promise.all(next.slice(done, done + AT_ONCE).map(open))) if (page) judge(page); else silent++;
  }

  for (const [group, id] of [[titles, 'same_title'], [descriptions, 'same_description']] as const) for (const paths of group.values()) if (paths.length > 1) paths.forEach((p) => note(id, p));
  if (!robotsAllows(robots, 'Googlebot', '/')) note('robots');
  const blocked = AI_SEARCH.filter((b) => !robotsAllows(robots, b, '/'));
  blocked.forEach((b) => note('ai_blocked', b));
  if (http?.startsWith('http://')) note('http');
  if (!sitemap) note('no_sitemap');
  if (!schema && scripts < pages.length) note('no_schema');
  if (wrong?.status === 200) note('soft_404');

  const left = queue.length - Math.min(done, next.length);
  return {
    website, site, pages, sitemap, problems: PROBLEM_IDS.filter((id) => found.has(id)).map((id) => ({ id, where: [...found.get(id)!] })),
    not_checked: [
      left > 0 && `${left} more ${left === 1 ? 'page' : 'pages'}. One check reads up to ${PAGES}.`,
      refused > 0 && `${refused} ${refused === 1 ? 'page' : 'pages'} that turned away automatic visitors.`,
      silent > 0 && `${silent} ${silent === 1 ? 'page' : 'pages'} that did not answer, or led to another website.`,
      scripts > 0 && `The text of ${scripts} ${scripts === 1 ? 'page' : 'pages'} built by scripts.`,
      'Google speed scores, backlinks, the Google Business Profile, and how pages look.',
    ].filter((x): x is string => Boolean(x)),
  };
}

const FIRST = {
  social: 'The saved address is a social media page. Edit the client, and add their own website.',
  down: 'The website does not open. Check the address in the client details first.',
  insecure: 'The secure (https) version of this website does not open. Browsers warn visitors away, so ask the host to fix the certificate first.',
};

/** Checks a client's website and saves the report. Agents reuse a report from the last day. */
export async function websiteReport(db: SupabaseClient, client: { id: string; website: string }, reuse = false): Promise<{ checked_at: string; report: WebsiteReport }> {
  if (!client.website || !URL.canParse(client.website)) throw new HttpError(400, 'No website is saved for this client. Edit the client and add it first.');
  if (reuse) {
    const old = (await db.from('source_snapshots').select('captured_at, payload').eq('client_id', client.id).eq('source', 'website').maybeSingle()).data;
    if (old && old.payload.website === client.website && Date.now() - Date.parse(old.captured_at) < FRESH) return { checked_at: old.captured_at, report: old.payload };
  }
  const first = await openFirst(client.website);
  if (typeof first === 'string') throw new HttpError(422, FIRST[first]);
  const report = await readWebsite(client.website, first), checked_at = new Date().toISOString();
  must(await db.from('source_snapshots').upsert({ client_id: client.id, source: 'website', captured_at: checked_at, payload: report }).select('source'));
  return { checked_at, report };
}

/** The report for an agent: problems first, so that nothing important is lost when a long result is shortened. */
export const reportForAgent = ({ checked_at, report: r }: { checked_at: string; report: WebsiteReport }) => ({
  checked_at, site: r.site, pages_read: r.pages.length,
  problems: r.problems.map((p) => ({ problem: PROBLEMS[p.id].label, important: PROBLEMS[p.id].big, for_agent: PROBLEMS[p.id].agent, where: p.where.slice(0, 6), more: Math.max(0, p.where.length - 6) || undefined })),
  not_checked: r.not_checked, sitemap: r.sitemap,
  pages: r.pages.map((p) => ({ path: p.path, status: p.status, title: p.title, description_length: p.description.length, words: p.words })),
});
