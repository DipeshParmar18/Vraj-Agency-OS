import type { AgentId } from './agents.js';

/** The full check of a client's own website. The app, the server and the agents all use this. */

/** `fix` says what to do in plain words. The first ones listed are shown first. */
export const PROBLEMS = {
  robots: { label: 'Google is blocked from the website', big: true, agent: 'seo', fix: 'Change robots.txt so that Google may read the pages.' },
  noindex: { label: 'Pages that tell Google not to list them', big: true, agent: 'seo', fix: 'Remove the noindex setting, unless a page is meant to stay out of Google.' },
  broken: { label: 'Pages that do not open', big: true, agent: 'web', fix: 'Repair the page, or send its address to a page that works.' },
  no_title: { label: 'Pages without a title', big: true, agent: 'seo', fix: 'Write a title of about 60 characters with the main search words.' },
  mobile: { label: 'Pages not set up for phones', big: true, agent: 'web', fix: 'Add the viewport setting, and check the page on a phone.' },
  http: { label: 'The old http address does not lead to the secure one', big: true, agent: 'web', fix: 'Redirect every http address to https.' },
  contact: { label: 'No form, phone link or email link on the first page', big: true, agent: 'web', fix: 'Add a call button, a WhatsApp link or a short form near the top.' },
  same_title: { label: 'Pages that share the same title', big: false, agent: 'seo', fix: 'Give each page its own title.' },
  no_description: { label: 'Pages without a search description', big: false, agent: 'seo', fix: 'Write a description of about 155 characters that gives a reason to click.' },
  same_description: { label: 'Pages that share the same description', big: false, agent: 'seo', fix: 'Give each page its own description.' },
  long_title: { label: 'Titles that Google may cut off', big: false, agent: 'seo', fix: 'Shorten the title to about 60 characters.' },
  no_heading: { label: 'Pages without a main heading', big: false, agent: 'seo', fix: 'Add one main heading (H1) that says what the page is about.' },
  thin: { label: 'Pages with very little text', big: false, agent: 'seo', fix: 'Answer the questions that a customer has before buying, or combine the page with another one.' },
  no_schema: { label: 'No schema markup seen', big: false, agent: 'seo', fix: 'Add schema markup for the business and its services, so that search engines and AI answers understand them.' },
  no_sitemap: { label: 'No sitemap found', big: false, agent: 'seo', fix: 'Add an XML sitemap, and send it to Google in Search Console.' },
  ai_blocked: { label: 'Some AI search tools are blocked', big: false, agent: 'seo', fix: 'Allow them in robots.txt, if the client wants to appear in AI answers.' },
  alt: { label: 'Pages with images that have no description', big: false, agent: 'web', fix: 'Add a short alt text to each image that carries meaning.' },
  soft_404: { label: 'A wrong address does not show an error', big: false, agent: 'web', fix: 'Make addresses that do not exist return a real 404 page.' },
  slow: { label: 'Pages that answered slowly', big: false, agent: 'web', fix: 'Check the page in PageSpeed Insights, then look at hosting, caching and image sizes.' },
  tracking: { label: 'No visitor tracking seen on the first page', big: false, agent: 'analytics', fix: 'Check that GA4 or Tag Manager is installed.' },
} as const satisfies Record<string, { label: string; big: boolean; agent: AgentId; fix: string }>;
export type ProblemId = keyof typeof PROBLEMS;
export const PROBLEM_IDS = Object.keys(PROBLEMS) as ProblemId[];

/** `where` holds page paths, or names for the problems that are not about pages. */
export interface Problem { id: ProblemId; where: string[] }
export interface PageRow { path: string; status: number; seconds: number; title: string; description: string; words: number }
export interface WebsiteReport {
  /** The address that was saved for the client when the check ran. */
  website: string;
  site: string;
  pages: PageRow[];
  problems: Problem[];
  sitemap: { url: string; pages: number } | null;
  /** What the check could not see, so that nobody guesses it. */
  not_checked: string[];
}

export const agentsFor = (r: WebsiteReport) => [...new Set(r.problems.map((p) => PROBLEMS[p.id].agent as AgentId))];

const some = (list: string[], n: number) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
export const FIX_TITLE = 'Fix website problems from the check';
/** One task for each agent, with everything from the check that is theirs. */
export function fixTask(r: WebsiteReport, agent: AgentId) {
  const mine = r.problems.filter((p) => PROBLEMS[p.id].agent === agent);
  const lines = mine.map((p) => `- ${PROBLEMS[p.id].label}${p.where.length ? `: ${some(p.where, 8)}` : ''}. ${PROBLEMS[p.id].fix}`);
  return {
    title: FIX_TITLE, agent_id: agent, priority: mine.some((p) => PROBLEMS[p.id].big) ? 'high' : 'medium',
    details: `Prepare the finished fixes for ${r.site}. Read each page before you write for it.\n\n${lines.join('\n')}`.slice(0, 4000),
  };
}
