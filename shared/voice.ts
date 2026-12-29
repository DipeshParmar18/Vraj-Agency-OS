/** Rules for speaking with Jarvis. The page and the server both use them. */
export const VOICE_LANGS = [['en-IN', 'English'], ['hi-IN', 'हिन्दी'], ['gu-IN', 'ગુજરાતી']] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number][0];

const YES = new Set(['yes', 'yeah', 'yep', 'haan', 'han', 'haa', 'ha', 'ji', 'हाँ', 'हां', 'हा', 'जी', 'હા', 'જી']);
const WITH_YES = new Set(['please', 'sure', 'ok', 'okay', 'do', 'it', 'that', 'go', 'ahead', 'jarvis', 'karo', 'kar', 'do', 'bhai', 'ठीक', 'है', 'करो', 'कर', 'दो', 'कीजिए', 'जार्विस', 'કરો', 'કરી', 'દો', 'જાર્વિસ', 'ભાઈ']);
/** A clear yes and nothing else. "Yes, but change the date" is not a yes, because Jarvis has to read the change back first. */
export function isYes(text: string): boolean {
  const words = text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 5 && YES.has(words[0]) && words.every((w) => YES.has(w) || WITH_YES.has(w));
}

/** The language of a text, from its letters. */
export const langOf = (text: string): VoiceLang => (/[\u0A80-\u0AFF]/.test(text) ? 'gu-IN' : /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN');

/** Text that is pleasant to hear, in short pieces, because some browsers stop in the middle of a long one. */
export function spokenPieces(text: string, most = 180): string[] {
  const plain = text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'link').replace(/^\s*[-•]\s/gm, ' ').replace(/[*#`|_>~]/g, ' ');
  const out: string[] = [];
  for (const sentence of plain.split(/(?<=[.!?।])\s+|\n+/)) {
    let line = '';
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length >= most) { out.push(line); line = ''; }
      line += (line && ' ') + word;
    }
    if (/[\p{L}\p{N}]/u.test(line)) out.push(line);
  }
  return out;
}
