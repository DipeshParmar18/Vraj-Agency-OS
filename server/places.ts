import { BUSINESS_TYPES, type Place, type PlaceSearch } from '../shared/places.js';
import { HttpError } from './env.js';

// Both services are free and need no key. The main Overpass server (overpass-api.de) is not for apps like this one,
// so the search uses Private.coffee, which allows any project. Search only when someone asks.
const HEADERS = { 'User-Agent': 'agency-lead-finder/1.0', 'Accept-Language': 'en' };
const MOST = 300;
/** Half the width of the widest area searched, in degrees: about 25 km. */
const REACH = 0.23;

/** The free servers often answer "busy" at once and work a moment later, so a busy answer is tried again. */
async function read(service: string, url: string, init: RequestInit = {}): Promise<any> {
  for (const wait of [1500, 3000, 5000, 0]) {
    const res = await fetch(url, { ...init, headers: { ...HEADERS, ...init.headers }, signal: AbortSignal.timeout(40_000) }).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    if (body) return body;
    console.error(service, res?.status ?? 'no answer');
    if (!wait || ![429, 502, 503, 504].includes(res?.status ?? 0)) break;
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new HttpError(503, 'The free map service is busy. Wait a minute, then try again.');
}

const text = (value: unknown, most = 200) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
/** The map can hold several values split by semicolons. The first one is used. */
const first = (tags: Record<string, unknown>, ...keys: string[]) => keys.map((k) => text(tags[k]).split(';')[0].trim()).find(Boolean) ?? '';

/** Anyone can edit the map, so a website is kept only when it is a normal web address, not a Google search. */
export function webAddress(value: string) {
  if (!value) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !/(^|\.)google\.[a-z.]+$/.test(u.hostname) ? u.href : '';
  } catch { return ''; }
}

export function toPlace(e: { type: string; id: number; tags?: Record<string, unknown> }): Place | null {
  const t = e.tags ?? {}, name = first(t, 'name:en', 'name');
  if (!name) return null;
  const email = first(t, 'email', 'contact:email');
  return {
    id: `${e.type}/${e.id}`, name,
    phone: first(t, 'phone', 'contact:phone', 'mobile', 'contact:mobile').slice(0, 60),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    website: webAddress(first(t, 'website', 'contact:website', 'url')),
    address: text(t['addr:full']) || ['addr:housenumber', 'addr:street', 'addr:suburb', 'addr:city'].map((k) => text(t[k])).filter(Boolean).join(', '),
    map: `https://www.openstreetmap.org/${e.type}/${e.id}`,
  };
}

function filters(type: string): string[] {
  const known = Object.keys(BUSINESS_TYPES).find((k) => k.toLowerCase() === type.toLowerCase());
  if (known) return BUSINESS_TYPES[known].map((tag) => { const [k, v] = tag.split('='); return `["name"]["${k}"="${v}"]`; });
  // Only letters and numbers go into the query, so typed text can never change it.
  const words = type.match(/[\p{L}\p{M}\p{N}]+/gu)?.join('.*');
  if (!words) throw new HttpError(400, 'Enter a type of business.');
  return [`["name"~"${words}",i][~"^(amenity|shop|office|craft|healthcare|tourism|leisure)$"~"."]`];
}

/** Finds businesses of one type in and around one place. */
export async function findPlaces(type: string, city: string): Promise<PlaceSearch> {
  const wanted = filters(type.trim());
  const [place] = await read('nominatim', `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: city, format: 'jsonv2', limit: '1' })}`);
  if (!place) throw new HttpError(404, `"${city}" was not found on the map. Check the spelling, or add the state or country.`);
  const lat = Number(place.lat), lon = Number(place.lon);
  const [south, north, west, east] = (place.boundingbox as string[]).map(Number);
  const box = [Math.max(south, lat - REACH), Math.max(west, lon - REACH), Math.min(north, lat + REACH), Math.min(east, lon + REACH)];
  if (!box.every(Number.isFinite)) throw new HttpError(503, 'The free map service gave an answer that could not be read. Try again.');
  const query = `[out:json][timeout:30][bbox:${box.join()}];(${wanted.map((f) => `nwr${f};`).join('')});out tags 2000;`;
  const found = await read('overpass', 'https://overpass.private.coffee/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }) });
  // A search that ran out of time still answers, with a remark in place of results.
  if (found.remark && !found.elements?.length) throw new HttpError(503, 'That search took too long. Try a smaller area.');

  const seen = new Set<string>();
  const all = (found.elements as Parameters<typeof toPlace>[0][]).map(toPlace).filter((p): p is Place => {
    // The same business is often drawn as both a point and a building.
    const key = p ? `${p.name}|${p.phone || p.address}`.toLowerCase() : '';
    return Boolean(p) && !seen.has(key) && Boolean(seen.add(key));
  });
  const reach = (p: Place) => Number(Boolean(p.phone)) + Number(Boolean(p.email)) + Number(Boolean(p.website));
  all.sort((a, b) => reach(b) - reach(a) || a.name.localeCompare(b.name));
  return { area: text(place.display_name, 300).split(',')[0] || city, places: all.slice(0, MOST), more: all.length > MOST };
}
