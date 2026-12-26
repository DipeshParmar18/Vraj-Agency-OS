import { strFromU8, unzipSync } from 'fflate';

export const MAX_SKILL = 60_000;
export interface NewSkill { title: string; content: string }
const TEXT = /\.(md|markdown|txt)$/i;
const base = (path: string) => path.split('/').pop()!;
const plain = (name: string) => base(name).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();

/** Uses the skill's own name when the file starts with one, as Claude skills do. */
function toSkill(content: string, fallback: string): NewSkill {
  const named = content.match(/^---\r?\n[\s\S]*?^name:[ \t]*["']?(.+?)["']?[ \t]*$[\s\S]*?^---/m)?.[1];
  const title = (named ? plain(`${named}.md`) : fallback).slice(0, 120) || 'Skill';
  const text = content.replaceAll('\0', '').trim();
  if (!text) throw new Error(`${title} is empty.`);
  if (text.length > MAX_SKILL) throw new Error(`${title} is too long: ${text.length.toLocaleString()} characters. The limit is ${MAX_SKILL.toLocaleString()}.`);
  return { title, content: text };
}

/** Reads a text file, or a .zip or .skill package. Only the text is used: scripts in a package never run. */
export async function readSkills(file: File): Promise<NewSkill[]> {
  if (file.size > 5_000_000) throw new Error(`${file.name} is larger than 5 MB.`);
  if (TEXT.test(file.name)) return [toSkill(await file.text(), plain(file.name))];
  if (!/\.(zip|skill)$/i.test(file.name)) throw new Error(`${file.name} cannot be used. Upload a .md, .txt, .zip or .skill file.`);
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => TEXT.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name) && f.originalSize < 400_000 }); }
  catch { throw new Error(`${file.name} could not be opened. It may be damaged.`); }
  const paths = Object.keys(files).sort();
  const mains = paths.filter((p) => /^skill\.md$/i.test(base(p)));
  // A package can hold several skills, each in its own folder with a SKILL.md.
  const groups = mains.length ? mains.map((m) => [m, ...paths.filter((p) => p !== m && p.startsWith(m.slice(0, -base(m).length)) && !mains.includes(p))]) : paths.length ? [paths] : [];
  if (!groups.length) throw new Error(`${file.name} has no text files in it.`);
  return groups.map(([first, ...rest]) => toSkill(
    [strFromU8(files[first]), ...rest.map((p) => `# File: ${base(p)}\n\n${strFromU8(files[p])}`)].join('\n\n'),
    plain(/^skill\.md$/i.test(base(first)) ? first.split('/').at(-2) ?? file.name : file.name)));
}

/** Crops a picture to a small square, so it loads quickly and any location data is removed. */
export async function readPicture(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be opened. Use a JPG, PNG or WebP file.'); });
  const side = Math.min(image.width, image.height), canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  // Tall pictures keep the top, where the face usually is.
  g.drawImage(image, (image.width - side) / 2, (image.height - side) / 5, side, side, 0, 0, 256, 256);
  return canvas.toDataURL('image/jpeg', 0.86);
}
