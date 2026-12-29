import { langOf, spokenPieces, type VoiceLang } from '../../shared/voice.js';

// The browser's own speech service, which is free. Chrome and Edge have it.
const Speech = () => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const canListen = () => Boolean(Speech());

export type Heard = { text: string } | { problem: 'blocked' | 'failed' };
/** Listens for one turn, until the person pauses. Empty text means that nothing was said. */
export function listenOnce(lang: string, onPart: (text: string) => void): { heard: Promise<Heard>; stop: () => void } {
  const r = new (Speech())();
  r.lang = lang; r.interimResults = true; r.maxAlternatives = 1;
  const heard = new Promise<Heard>((done) => {
    let text = '';
    r.onresult = (e: any) => { text = [...e.results].map((x: any) => x[0].transcript).join(' ').trim(); onPart(text); };
    r.onerror = (e: any) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') done({ problem: 'blocked' }); else if (e.error !== 'no-speech' && e.error !== 'aborted') done({ problem: 'failed' }); };
    r.onend = () => done({ text });
    try { r.start(); } catch { done({ problem: 'failed' }); }
  });
  return { heard, stop: () => r.abort() };
}

const voices = () => new Promise<SpeechSynthesisVoice[]>((done) => {
  const now = speechSynthesis.getVoices();
  if (now.length) return done(now);
  speechSynthesis.addEventListener('voiceschanged', () => done(speechSynthesis.getVoices()), { once: true });
  setTimeout(() => done(speechSynthesis.getVoices()), 1000);
});

let turn = 0;
export const hush = () => { turn++; if ('speechSynthesis' in window) speechSynthesis.cancel(); };
/** Reads a text aloud. Returns false when this computer has no voice for its language. */
export async function speak(text: string): Promise<boolean> {
  hush();
  if (!('speechSynthesis' in window)) return false;
  const mine = turn, lang: VoiceLang = langOf(text), all = await voices();
  const fits = (l: string) => all.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(l.toLowerCase()));
  const voice = fits(lang)[0] ?? fits(lang.slice(0, 2))[0];
  if (!voice && lang !== 'en-IN') return false;
  for (const piece of spokenPieces(text.slice(0, 2500))) {
    if (mine !== turn) break;
    await new Promise<void>((next) => {
      const u = new SpeechSynthesisUtterance(piece);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? lang; u.onend = () => next(); u.onerror = () => next();
      speechSynthesis.speak(u);
    });
  }
  return true;
}
