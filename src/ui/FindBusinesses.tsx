import { useState } from 'react';
import { BUSINESS_TYPES, placeLead, type Place, type PlaceSearch } from '../../shared/places.js';
import { api, refresh, store } from '../lib/store.js';
import type { Lead } from '../lib/types.js';
import { Empty, Field, Form, Modal, Notice, Tag, toast } from './bits.js';

/** Free places to look when the map has little. These open in a new tab, and good ones are added by hand. */
const ELSEWHERE = [
  ['Google Maps', (type: string, city: string) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${type} in ${city}` })}`],
  ['Google', (type: string, city: string) => `https://www.google.com/search?${new URLSearchParams({ q: `${type} in ${city}` })}`],
  ['Businesses running Meta ads', (type: string) => `https://www.facebook.com/ads/library/?${new URLSearchParams({ active_status: 'active', ad_type: 'all', country: 'ALL', q: type })}`],
] as const;

const same = (s: string) => s.trim().toLowerCase();

export function FindBusinesses({ leads, onClose }: { leads: Lead[]; onClose: () => void }) {
  const [found, setFound] = useState<PlaceSearch & { type: string; city: string }>();
  const [picked, setPicked] = useState<string[]>([]);
  const saved = new Set(leads.flatMap((l) => [same(l.name), same(l.company)]));
  const isSaved = (p: Place) => saved.has(same(p.name));
  const flip = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  return (
    <Modal title="Find businesses" onClose={onClose}>
      <div className="stack">
        <Form submit="Search" onSubmit={async (d) => {
          const result = await api<PlaceSearch>('places', { type: d.type, city: d.city });
          setPicked([]); setFound({ ...result, type: d.type, city: d.city });
        }}>
          <div className="two">
            <Field label="Type of business" hint="Pick one, or type your own words."><input name="type" list="business-types" required minLength={2} maxLength={60} placeholder="Dentists" autoComplete="off" /></Field>
            <Field label="City or area"><input name="city" required minLength={2} maxLength={100} placeholder="Ahmedabad" /></Field>
          </div>
          <datalist id="business-types">{Object.keys(BUSINESS_TYPES).map((t) => <option key={t} value={t} />)}</datalist>
        </Form>
        {found && !found.places.length && <Empty title={`Nothing found in ${found.area}.`}>Try another type of business, or a bigger city.</Empty>}
        {found && found.places.length > 0 && <>
          <p className="muted small">{found.more ? `The ${found.places.length} with the most contact details` : `${found.places.length} found`} in and around {found.area}. The map can be out of date, so check each one on Google first.</p>
          <Form submit={picked.length ? `Save ${picked.length} as ${picked.length === 1 ? 'a lead' : 'leads'}` : 'Save as leads'} off={!picked.length} onSubmit={async () => {
            const today = new Date().toLocaleDateString('en-CA');
            let done = 0;
            try {
              for (const p of found.places.filter((x) => picked.includes(x.id))) {
                await store.insert('leads', placeLead(p, found.type, found.area, today));
                setPicked((now) => now.filter((id) => id !== p.id)); // so a second try never saves it twice
                done++;
              }
            } finally { if (done) refresh('leads'); }
            toast(done === 1 ? 'Lead saved' : `${done} leads saved`);
          }}>
            <div className="places">{found.places.map((p) => <div key={p.id} className="place">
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
    </Modal>
  );
}
