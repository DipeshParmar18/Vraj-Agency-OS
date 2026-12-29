import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

// Addresses an agent must never reach: private networks, loopback, cloud metadata.
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(net, bits, 'ipv4');

export function isPublicIp(ip: string) {
  // IPv6 is refused outright: it has several ways to wrap a private IPv4 address.
  return isIP(ip) === 4 && !blocked.check(ip, 'ipv4');
}

const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');

/** The page must be on the client's own website, over https, on the normal port. */
export function assertAllowedUrl(url: string, website: string): URL {
  const u = new URL(url);
  const site = new URL(website);
  if (u.protocol !== 'https:' || u.port || u.username || u.password) throw new Error('Only normal https pages can be read.');
  if (isIP(u.hostname.replace(/^\[|\]$/g, ''))) throw new Error('Addresses must use a domain name.');
  if (bare(u.hostname) !== bare(site.hostname)) throw new Error(`Only pages on ${bare(site.hostname)} can be read for this client.`);
  return u;
}

// The address is checked at the moment of connecting, so DNS cannot change in between.
const safeLookup: LookupFunction = (host, _options, cb) => {
  lookup(host, { all: true, family: 4 }, (err, list) => {
    if (err) return cb(err, '', 0);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) return cb(new Error('That address is not public.'), '', 0);
    if ((_options as { all?: boolean }).all) return (cb as unknown as (e: null, l: typeof list) => void)(null, list);
    cb(null, list[0].address, 4);
  });
};

const MAX_BYTES = 1_500_000;

interface Answer { status: number; location?: string; type: string; robots: string; body: string }
function get(u: URL): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const send = u.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(u, { lookup: safeLookup, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AgencySiteReview/1.0)', Accept: 'text/html,*/*;q=0.5' } }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, type: res.headers['content-type'] ?? '', robots: String(res.headers['x-robots-tag'] ?? ''), body: Buffer.concat(chunks).toString('utf8') });
      res.on('data', (c: Buffer) => {
        size += c.length;
        chunks.push(c);
        if (size > MAX_BYTES) { finish(); res.destroy(); }
      });
      res.on('end', finish);
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('The page took too long to load.')), 15_000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end();
  });
}

const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function summarizeHtml(html: string) {
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))?.slice(2).find((x) => x != null) ?? '';
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (n: string) => decode(attr(metas.find((m) => attr(m, 'name').toLowerCase() === n) ?? '', 'content'));
  const heads = (n: number) => [...html.matchAll(new RegExp(`<h${n}\\b[^>]*>([\\s\\S]*?)</h${n}>`, 'gi'))].map((m) => decode(m[1])).filter(Boolean).slice(0, 25);
  const images = html.match(/<img\b[^>]*>/gi) ?? [];
  const main = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  return {
    title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''),
    meta_description: meta('description'), robots: meta('robots'),
    has_mobile_viewport: Boolean(meta('viewport')),
    canonical: attr((html.match(/<link\b[^>]*>/gi) ?? []).find((l) => attr(l, 'rel').toLowerCase() === 'canonical') ?? '', 'href'),
    h1: heads(1), h2: heads(2),
    images: images.length, images_without_alt: images.filter((i) => !/\balt\s*=/i.test(i)).length,
    forms: (html.match(/<form\b/gi) ?? []).length,
    schema_types: [...new Set([...html.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map((m) => m[1]))].slice(0, 20),
    links: [...new Set((html.match(/<a\b[^>]*>/gi) ?? []).map((a) => attr(a, 'href')).filter((h) => h && !/^(#|mailto:|tel:|javascript:)/i.test(h)))].slice(0, 60),
    text: decode(main.replace(/<head[\s\S]*?<\/head>/i, ' ')).slice(0, 12_000),
  };
}

/** Opens an address and follows its redirects. Without `website`, a redirect may lead to another public site. */
export async function openFile(url: string, website?: string) {
  let u = assertAllowedUrl(url, website ?? url);
  for (let hop = 0; hop < 5; hop++) {
    const started = Date.now(), r = await get(u);
    if (r.status >= 300 && r.status < 400 && r.location) {
      const next = new URL(r.location, u).href;
      u = assertAllowedUrl(next, website ?? next);
      continue;
    }
    return { url: u.href, status: r.status, type: r.type, robots: r.robots, body: r.body, ms: Date.now() - started };
  }
  throw new Error('Too many redirects.');
}
export type Opened = Awaited<ReturnType<typeof openFile>>;

export async function openPage(url: string, website?: string) {
  const r = await openFile(url, website);
  if (!/html/i.test(r.type)) throw new Error(`That address returned ${r.type || 'no content type'}, not a web page (status ${r.status}).`);
  return { url: r.url, status: r.status, html: r.body };
}

/** Where the plain http address of a site leads. Null when it does not answer, which is safe too. */
export async function httpLeadsTo(host: string): Promise<string | null> {
  try { const r = await get(new URL(`http://${host}/`)); return r.status >= 300 && r.status < 400 && r.location ? new URL(r.location, `http://${host}/`).href : `http://${host}/`; }
  catch { return null; }
}

export async function readWebPage(url: string, website: string) {
  const { html, ...page } = await openPage(url, website);
  return { ...page, ...summarizeHtml(html) };
}
