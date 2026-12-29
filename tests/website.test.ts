import { describe, expect, it } from 'vitest';
import { agentsFor, fixTask } from '../shared/website.js';
import { readWebsite, reportForAgent, robotsAllows } from '../server/website-report.js';

const page = (o: { title?: string; description?: string; body?: string; head?: string } = {}) =>
  `<html><head>${o.title === '' ? '' : `<title>${o.title ?? 'A page'}</title>`}<meta name="viewport" content="w">${o.description === '' ? '' : `<meta name="description" content="${o.description ?? 'About it'}">`}${o.head ?? ''}</head><body><h1>Hi</h1>${o.body ?? 'word '.repeat(200)}</body></html>`;
type Fake = Record<string, { status?: number; type?: string; robots?: string; body?: string; ms?: number }>;
function check(files: Fake, http: string | null = 'https://acme.test/') {
  const asked: string[] = [];
  const open = async (url: string) => {
    const path = new URL(url).pathname; asked.push(path);
    const f = files[path] ?? { status: 404 };
    return { url, status: 200, type: 'text/html', robots: '', body: '', ms: 200, ...f };
  };
  return readWebsite('https://acme.test', { url: 'https://acme.test/', html: files['/'].body! }, { open, http: async () => http }).then((report) => ({ report, asked, ids: report.problems.map((p) => p.id), where: (id: string) => report.problems.find((p) => p.id === id)?.where }));
}
const sitemap = (...paths: string[]) => ({ type: 'text/xml', body: `<urlset>${paths.map((p) => `<url><loc>https://acme.test${p}</loc></url>`).join('')}</urlset>` });
const good = '<script src="https://www.googletagmanager.com/gtm.js"></script><script type="application/ld+json">{"@type":"Dentist"}</script>';

describe('robots.txt', () => {
  it('uses the group for the bot, and lets the longest rule win', () => {
    const txt = 'User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.php$\n\nUser-agent: GPTBot\nUser-agent: PerplexityBot\nDisallow: /';
    expect(robotsAllows(txt, 'Googlebot', '/')).toBe(true);
    expect(robotsAllows(txt, 'Googlebot', '/private/x')).toBe(false);
    expect(robotsAllows(txt, 'Googlebot', '/private/open/x')).toBe(true);
    expect(robotsAllows(txt, 'Googlebot', '/a/b.php')).toBe(false);
    expect(robotsAllows(txt, 'Googlebot', '/a/b.php5')).toBe(true);
    expect(robotsAllows(txt, 'perplexitybot', '/')).toBe(false);
    expect(robotsAllows('User-agent: *\nDisallow:', 'Googlebot', '/')).toBe(true);
    expect(robotsAllows('', 'Googlebot', '/')).toBe(true);
  });
});

describe('website check', () => {
  it('finds nothing wrong with a good site', async () => {
    const { ids, report } = await check({ '/': { body: page({ title: 'Home', head: good, body: `<a href="tel:1">Call</a>${'word '.repeat(200)}` }) }, '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow:' }, '/sitemap.xml': sitemap('/') });
    expect(ids).toEqual([]);
    expect(report.sitemap).toEqual({ url: 'https://acme.test/sitemap.xml', pages: 1 });
    expect(agentsFor(report)).toEqual([]);
  });

  it('names each problem with its page, and gives it to the right agent', async () => {
    const { ids, where, report, asked } = await check({
      '/': { body: page({ title: 'Home', body: '<a href="/a">A</a><a href="/a/">A again</a><a href="/gone">Gone</a><a href="/cart">Cart</a><a href="/secret/x">Secret</a><a href="https://other.test/">Other</a><a href="/x.pdf">File</a>' }) },
      '/a': { body: page({ title: 'Same' }), robots: 'noindex', ms: 4000 },
      '/b': { body: page({ title: 'Same', description: '', body: '<img src="x">short' }) },
      '/locked': { status: 403 },
      '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /secret\nUser-agent: PerplexityBot\nDisallow: /\nSitemap: https://acme.test/map.xml' },
      '/map.xml': sitemap('/b', '/locked'),
    }, 'http://acme.test/');
    expect(ids).toEqual(expect.arrayContaining(['noindex', 'broken', 'http', 'contact', 'same_title', 'no_description', 'thin', 'no_schema', 'ai_blocked', 'alt', 'slow', 'tracking']));
    expect(where('broken')).toEqual(['/gone']); // a page that turns visitors away is not a broken page
    expect(where('noindex')).toEqual(['/a']);
    expect(where('same_title')).toEqual(['/a', '/b']);
    expect(where('ai_blocked')).toEqual(['PerplexityBot']);
    expect(asked.filter((p) => ['/cart', '/secret/x', '/x.pdf', '/a/'].includes(p))).toEqual([]);
    expect(report.not_checked.join()).toContain('turned away');
    expect(agentsFor(report).sort()).toEqual(['analytics', 'seo', 'web']);
    const task = fixTask(report, 'web');
    expect(task).toMatchObject({ agent_id: 'web', priority: 'high' });
    expect(task.details).toContain('/gone');
    expect(task.details).not.toContain('same title');
    expect(JSON.stringify(reportForAgent({ checked_at: 'now', report })).indexOf('problems')).toBeLessThan(200);
  });

  it('stops at 15 pages and says so, and does not judge the text of a page built by scripts', async () => {
    const paths = Array.from({ length: 30 }, (_, i) => `/p${i}`);
    const app = { body: '<title>App</title><div id="root"></div><script src="a.js"></script>' };
    const { report, ids } = await check({ '/': app, '/sitemap.xml': sitemap(...paths), ...Object.fromEntries(paths.map((p, i) => [p, { body: page({ title: `P${i}` }) }])) });
    expect(report.pages).toHaveLength(15);
    expect(report.not_checked[0]).toContain('16 more pages');
    expect(ids).not.toContain('contact');
    expect(ids).not.toContain('thin');
  });
});
