import { useState } from 'react';
import { SERVICES } from '../../shared/agents.js';
import { BUSINESS_TYPES, placeLead, POPULAR_CITIES, POPULAR_TYPES, type Place, type PlaceSearch } from '../../shared/places.js';
import { api, refresh, store } from '../lib/store.js';
import type { Lead } from '../lib/types.js';
import { Empty, Field, Form, Notice, Panel, Tag, toast } from './bits.js';

/** Free places to look when the map has little. These open in a new tab, and good ones are added by hand. */
const ELSEWHERE = [
  ['Google Maps', (type: string, city: string) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${type} in ${city}` })}`],
  ['Google', (type: string, city: string) => `https://www.google.com/search?${new URLSearchParams({ q: `${type} in ${city}` })}`],
  ['Businesses running Meta ads', (type: string) => `https://www.facebook.com/ads/library/?${new URLSearchParams({ active_status: 'active', ad_type: 'all', country: 'ALL', q: type })}`],
] as const;

const FILTERS = [
  ['phone', 'Has phone', (p: Place) => Boolean(p.phone)],
  ['website', 'Has website', (p: Place) => Boolean(p.website)],
  ['no-website', 'No website listed', (p: Place) => !p.website],
] as const;

/** Buttons that each turn one choice on or off. */
const Chips = ({ label, options, on, flip }: { label: string; options: readonly (readonly [id: string, text: string])[]; on: (id: string) => boolean; flip: (id: string) => void }) => (
  <div className="chips" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={on(id)} onClick={() => flip(id)}>{text}</button>)}</div>
);

const same = (s: string) => s.trim().toLowerCase();

export function FindBusinesses({ leads }: { leads: Lead[] }) {
  const [found, setFound] = useState<PlaceSearch & { type: string; city: string }>();
  const [type, setType] = useState('');
  const [city, setCity] = useState('');
  const [service, setService] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const saved = new Set(leads.flatMap((l) => [same(l.name), same(l.company)]));
  const isSaved = (p: Place) => saved.has(same(p.name));
  const flip = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const flipFilter = (id: string) => setFilters((now) => {
    if (now.includes(id)) return now.filter((x) => x !== id);
    const opposite = id === 'website' ? 'no-website' : id === 'no-website' ? 'website' : '';
    return [...now.filter((x) => x !== opposite), id];
  });
  const shown = found?.places.filter((p) => FILTERS.every(([id, , fits]) => !filters.includes(id) || fits(p)) && !(filters.includes('new') && isSaved(p))) ?? [];
  // Only what is on the screen is saved, so a filter never hides something that gets saved.
  const chosen = shown.filter((p) => picked.includes(p.id) && !isSaved(p));
  return (
    <Panel title="Search for businesses">
      <div className="pad stack">
        <Form submit="Search" onSubmit={async (d) => {
          const result = await api<PlaceSearch>('places', { type: d.type, city: d.city });
          setPicked([]); setFound({ ...result, type: d.type, city: d.city });
        }}>
          <div className="two">
            <div className="stack-s">
              <Field label="Type of business" hint="Tap one below, or type any other."><input name="type" list="business-types" required minLength={2} maxLength={60} value={type} onChange={(e) => setType(e.target.value)} autoComplete="off" /></Field>
              <Chips label="Popular types" options={POPULAR_TYPES.map((t) => [t, t])} on={(t) => same(t) === same(type)} flip={setType} />
            </div>
            <div className="stack-s">
              <Field label="City or area" hint="Tap one below, or type any other."><input name="city" required minLength={2} maxLength={100} value={city} onChange={(e) => setCity(e.target.value)} /></Field>
              <Chips label="Popular cities" options={POPULAR_CITIES.map((c) => [c, c])} on={(c) => same(c) === same(city)} flip={setCity} />
            </div>
          </div>
          <Field label="Service to offer them" hint="Saved in the lead's notes."><select value={service} onChange={(e) => setService(e.target.value)}><option value="">Decide later</option>{SERVICES.map((s) => <option key={s.id}>{s.service}</option>)}</select></Field>
          <datalist id="business-types">{Object.keys(BUSINESS_TYPES).map((t) => <option key={t} value={t} />)}</datalist>
        </Form>
        {found && !found.places.length && <Empty title={`Nothing found in ${found.area}.`}>Try another type of business, or a bigger city.</Empty>}
        {found && found.places.length > 0 && <>
          <p className="muted small">{found.more ? `The ${found.places.length} with the most contact details` : `${found.places.length} found`} in and around {found.area}. The map can be out of date, so check each one on Google first.</p>
          <Chips label="Show only" options={[...FILTERS.map(([id, text]) => [id, text] as const), ['new', 'Not saved yet']]} on={(id) => filters.includes(id)} flip={flipFilter} />
          {filters.length > 0 && <p className="muted small">{shown.length ? `Showing ${shown.length} of ${found.places.length}.` : 'None match. Turn off a filter to see more.'}</p>}
          <Form submit={chosen.length ? `Save ${chosen.length} as ${chosen.length === 1 ? 'a lead' : 'leads'}` : 'Save as leads'} off={!chosen.length} onSubmit={async () => {
            const today = new Date().toLocaleDateString('en-CA');
            let done = 0;
            try {
              for (const p of chosen) {
                await store.insert('leads', placeLead(p, found.type, found.area, today, service));
                setPicked((now) => now.filter((id) => id !== p.id)); // so a second try never saves it twice
                done++;
              }
            } finally { if (done) refresh('leads'); }
            toast(done === 1 ? 'Lead saved' : `${done} leads saved`);
          }}>
            <div className="places">{shown.map((p) => <div key={p.id} className="place">
              <label className="check"><input type="checkbox" checked={picked.includes(p.id)} disabled={isSaved(p)} onChange={() => flip(p.id)} />
                <span><b>{p.name}</b><span className="muted small">{[p.phone, p.email, p.address].filter(Boolean).join(', ') || 'No contact details on the map'}</span></span>
                {isSaved(p) ? <Tag tone="good">Saved</Tag> : !p.website && <Tag>No website listed</Tag>}
              </label>
              <div className="row small">
                {p.website && <a href={p.website} target="_blank" rel="noopener noreferrer">Website</a>}
                <a href={`https://www.google.com/search?${new URLSearchParams({ q: `${p.name} ${found.area}` })}`} target="_blank" rel="noopener noreferrer">Check on Google</a>
                <a href={p.map} target="_blank" rel="noopener noreferrer">Map</a>
              </div>
            </div>)}</div>
          </Form>
        </>}
        {found && <div className="row small"><span className="muted">Look for more, free:</span>{ELSEWHERE.map(([label, url]) => <a key={label} href={url(found.type, found.city)} target="_blank" rel="noopener noreferrer">{label}</a>)}</div>}
        <Notice>Free business details from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>. Some businesses will be missing.</Notice>
      </div>
    </Panel>
  );
}
