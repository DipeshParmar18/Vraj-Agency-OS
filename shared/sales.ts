/** What makes a lead qualified, and what a website check can find. The app, the server and the Sales agent all use this. */

export const PARTS = [
  { id: 'need', label: 'Clear need we can fix', short: 'need', points: [0, 15, 30], levels: ['No problem seen', 'Small problems', 'A clear problem we fix'] },
  { id: 'pay', label: 'Able to pay', short: 'can pay', points: [0, 12, 25], levels: ['Not known, or unlikely', 'Some signs, such as many reviews', 'Strong signs, such as ads or several branches'] },
  { id: 'reach', label: 'Can reach the decision maker', short: 'reach', points: [0, 10, 20], levels: ['No working contact', 'General phone or email', 'Owner or manager known'] },
  { id: 'fit', label: 'Fits our services and area', short: 'fit', points: [0, 8, 15], levels: ['Poor fit', 'Partly', 'Good fit'] },
  { id: 'timing', label: 'Buying signal now', short: 'timing', points: [0, 5, 10], levels: ['None seen', 'A weak sign', 'Hiring, launching or asking now'] },
] as const;
export type PartId = (typeof PARTS)[number]['id'];
export type Levels = Record<PartId, number>;
export const QUALIFIED = 70, NURTURE = 40;

interface Scored { score: number | null; score_reason: string; email: string; phone: string }
export const hasContact = (l: Pick<Scored, 'email' | 'phone'>) => Boolean(l.email || l.phone);

/** Turns the picked levels into the score and the text that are saved. */
export function scoreLead(levels: Levels, note = '') {
  const points = PARTS.map((p) => p.points[levels[p.id]] ?? 0);
  const parts = PARTS.map((p, i) => `${p.short} ${points[i]}/${p.points[2]}`).join(', ');
  return { score: points.reduce<number>((a, b) => a + b, 0), score_reason: `${parts[0].toUpperCase()}${parts.slice(1)}.${note.trim() ? ` ${note.trim()}` : ''}` };
}
/** Reads the levels back from the saved text. Null when the lead was scored in some other way. */
export function readLevels(reason: string): { levels: Levels; note: string } | null {
  const levels = {} as Levels;
  for (const p of PARTS) {
    const got = reason.match(new RegExp(`\\b${p.short} (\\d+)/${p.points[2]}\\b`, 'i'));
    const level = got ? (p.points as readonly number[]).indexOf(Number(got[1])) : -1;
    if (level < 0) return null;
    levels[p.id] = level;
  }
  return { levels, note: reason.replace(/^.*?timing \d+\/10\.\s*/i, '') };
}

export type Verdict = { id: 'qualified' | 'nurture' | 'skip' | 'missing'; label: string; why: string };
/** A good score is not enough: without a contact and a need, a lead is never qualified. */
export function verdict(l: Scored): Verdict | null {
  if (l.score == null) return null;
  if (l.score < NURTURE) return { id: 'skip', label: 'Skip', why: `The score is below ${NURTURE}.` };
  const missing = [!hasContact(l) && 'a phone number or email', readLevels(l.score_reason)?.levels.need === 0 && 'a need we can fix'].filter(Boolean);
  if (missing.length) return { id: 'missing', label: 'Not qualified yet', why: `Still needs ${missing.join(' and ')}.` };
  return l.score >= QUALIFIED ? { id: 'qualified', label: 'Qualified', why: `The score is ${QUALIFIED} or more, with a contact and a need.` }
    : { id: 'nurture', label: 'Nurture', why: `The score is between ${NURTURE} and ${QUALIFIED - 1}. Keep in touch until something changes.` };
}

// Website check ------------------------------------------------------------------
/** `say` finishes the sentence "I looked at your website and ...". */
export const FINDINGS = {
  down: { label: 'The website does not open', big: true, service: 'Website development', say: 'the page did not open for me' },
  social: { label: 'Only a social media page', big: true, service: 'Website development', say: 'found only a social media page, not a website of your own' },
  insecure: { label: 'No secure (https) page', big: true, service: 'Website development', say: 'the secure version of the page did not open, so browsers can warn visitors away' },
  hidden: { label: 'Tells Google not to list it', big: true, service: 'SEO', say: 'the page has a setting that asks Google not to list it' },
  mobile: { label: 'Not set up for phones', big: true, service: 'Website development', say: 'it is not set up to fit phone screens' },
  contact: { label: 'No form, phone link or email link on the page', big: true, service: 'Website development', say: 'could not find a quick way to call or send an enquiry from the first page' },
  title: { label: 'No page title', big: true, service: 'SEO', say: 'the page has no title for Google to show' },
  description: { label: 'No search description', big: false, service: 'SEO', say: 'the page has no description for Google to show' },
  heading: { label: 'No main heading', big: false, service: 'SEO', say: 'the page has no main heading that says what you do' },
  tracking: { label: 'No visitor tracking seen', big: false, service: 'Google Ads', say: 'could not see any visitor tracking, which makes it hard to know which ads bring enquiries' },
} as const;
export type FindingId = keyof typeof FINDINGS;

const LINE = /^Website check on (\d{4}-\d{2}-\d{2}): (.*)$/m;
const CLEAR = 'nothing obvious found';
/** Keeps the latest check in the lead's notes, where the owner and the Sales agent both read it. */
export function noteCheck(notes: string, ids: FindingId[], today: string) {
  const line = `Website check on ${today}: ${ids.length ? ids.map((id) => FINDINGS[id].label).join('; ') : CLEAR}.`;
  return LINE.test(notes) ? notes.replace(LINE, () => line) : [notes.trim(), line].filter(Boolean).join('\n');
}
export function readCheck(notes: string): { date: string; ids: FindingId[] } | null {
  const m = notes.match(LINE);
  return m && { date: m[1], ids: (Object.keys(FINDINGS) as FindingId[]).filter((id) => m[2].includes(FINDINGS[id].label)) };
}
/** The need level a check supports: one big problem, or three small ones, is a clear need. */
export const needLevel = (ids: FindingId[]) => (ids.some((id) => FINDINGS[id].big) || ids.length >= 3 ? 2 : ids.length ? 1 : 0);

// First message ------------------------------------------------------------------
/** One point and one question, as in the Sales agent's guide. Null when nothing true can be said yet. */
export function firstMessage(l: { company: string; name: string; website: string; notes: string }, agency: string) {
  const who = l.company || l.name, check = readCheck(l.notes), top = check?.ids[0];
  const seen = top ? `I looked at the website of ${who} and ${FINDINGS[top].say}.` : !l.website ? `I looked for ${who} online and could not find a website.` : null;
  if (!seen) return null;
  return {
    subject: `${who} website`.toLowerCase(),
    body: `Hello,\n\n${seen}\n\nIs someone already working on this for you?\n\n${agency}\n\nIf this is not useful, reply "no" and I will not write again.`,
  };
}
/** India's medical advertising rules (October 2026) limit how these businesses can be marketed. */
export const isHealth = (l: { name: string; company: string; notes: string }) => /\b(dent(al|ists?)|clinics?|hospitals?|doctors?|dr)\b/i.test(`${l.name} ${l.company} ${l.notes}`);
