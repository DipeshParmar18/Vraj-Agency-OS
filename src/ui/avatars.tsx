import { BarChart3, Code2, Handshake, Megaphone, PenLine, Search, Share2, Target, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AgentId } from '../../shared/agents.js';

// Original drawings made for this app. They borrow each hero's colors, not any published artwork.
interface Look { back: string; suit: string; trim: string; skin: string; icon: LucideIcon; behind?: ReactNode; front: ReactNode }

const Eyes = ({ y = 43, color = '#1d1a1a' }: { y?: number; color?: string }) => <><circle cx="41.5" cy={y} r="1.9" fill={color} /><circle cx="54.5" cy={y} r="1.9" fill={color} /></>;
const Smile = () => <path d="M43 52.5q5 3.6 10 0" fill="none" stroke="#8a4b3a" strokeWidth="1.8" strokeLinecap="round" />;

const LOOKS: Record<Exclude<AgentId, 'jarvis'>, Look> = {
  google_ads: { // an engineer with gold goggles pushed up
    back: '#f6c453', suit: '#b3131b', trim: '#f6c453', skin: '#e2ae88', icon: Target,
    front: <>
      <path d="M31 40c-2-17 8-24 18-24s19 7 16 24c-2-7-5-10-8-11-6 2-13 2-18 0-4 1-6 5-8 11Z" fill="#2b2020" />
      <path d="M31.5 31h33" stroke="#7c0d13" strokeWidth="4" />
      <circle cx="41" cy="31" r="6" fill="#7c0d13" /><circle cx="55" cy="31" r="6" fill="#7c0d13" /><circle cx="41" cy="31" r="3.7" fill="#fff0b8" /><circle cx="55" cy="31" r="3.7" fill="#fff0b8" />
      <Eyes y={45} /><Smile />
    </>,
  },
  seo: { // a blue eye mask and a striped collar
    back: '#dbe7f8', suit: '#1f4e9e', trim: '#ffffff', skin: '#f0c3a0', icon: Search,
    front: <>
      <path d="M32 36c-3-13 5-20 17-20 11 0 17 7 15 20-2-5-4-8-6-9-8 2-16 1-20-1-3 2-5 5-6 10Z" fill="#d6a043" />
      <path d="M32 39c5-3 11-3 16 0 5-3 11-3 16 0 0 7-3 10-8 10-4 0-6-2-8-4-2 2-4 4-8 4-5 0-8-3-8-10Z" fill="#1f4e9e" />
      <Eyes color="#ffffff" /><path d="M43 54.5q5 3 10 0" fill="none" stroke="#8a4b3a" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M33 69q15 8 30 0" fill="none" stroke="#c8202f" strokeWidth="4" />
    </>,
  },
  meta_ads: { // long red hair and a dark suit
    back: '#f3c9c4', suit: '#1c1c22', trim: '#e23b3b', skin: '#f3cbb1', icon: Megaphone,
    behind: <path d="M27 66c-3-14-3-50 21-50s24 36 21 50c-6 6-36 6-42 0Z" fill="#a8321f" />,
    front: <><path d="M31 44c-1-18 6-25 17-25s18 7 17 25c-3-9-8-14-14-17-5 6-14 9-20 17Z" fill="#c2412a" /><Eyes y={44} /><Smile /><path d="M36 69l12 9 12-9" fill="none" stroke="#e23b3b" strokeWidth="2.5" /></>,
  },
  content: { // dark hair tied back, with an earpiece
    back: '#cfd8e3', suit: '#2a3a55', trim: '#9fc3ee', skin: '#eebd9c', icon: PenLine,
    behind: <circle cx="48" cy="17" r="8" fill="#231a1a" />,
    front: <><path d="M31 43c-2-17 6-24 17-24s19 7 17 24c-2-8-6-12-10-14-8 1-18 3-24 14Z" fill="#33262a" /><Eyes /><Smile /><path d="M64.5 40v7q0 7-9 8" fill="none" stroke="#1b2536" strokeWidth="2" /><rect x="62.5" y="37" width="4.5" height="9" rx="2.2" fill="#1b2536" /></>,
  },
  social: { // long fair hair, a winged headband and a red cape
    back: '#cfe3f1', suit: '#3b4754', trim: '#ffffff', skin: '#f0c4a2', icon: Share2,
    behind: <><path d="M14 98c-2-18 8-30 20-34h28c12 4 22 16 20 34Z" fill="#b3202c" /><path d="M27 66c-3-14-3-50 21-50s24 36 21 50c-6 5-36 5-42 0Z" fill="#c99a3c" /></>,
    front: <><path d="M31 42c-1-17 6-24 17-24s18 7 17 24c-3-7-7-11-12-13-7 3-16 5-22 13Z" fill="#e2b654" /><path d="M31 33q17-6 34 0" fill="none" stroke="#8896a5" strokeWidth="4" /><path d="M31 33c-6-3-9-9-9-16 6 2 10 7 11 14ZM65 33c6-3 9-9 9-16-6 2-10 7-11 14Z" fill="#f4f7fa" stroke="#8896a5" strokeWidth="1" /><Eyes y={43} /><path d="M37 50c2 10 6 12 11 12s9-2 11-12c-3 3-7 1-11 1s-8 2-11-1Z" fill="#d1a045" /><path d="M44 54.5q4 2.5 8 0" fill="none" stroke="#8a4b3a" strokeWidth="1.8" strokeLinecap="round" /></>,
  },
  web: { // a red hood and a blue scarf over the face
    back: '#bcd6fb', suit: '#1d4fb5', trim: '#ffffff', skin: '#c98f68', icon: Code2,
    behind: <path d="M24 70c-2-28 2-58 24-58s26 30 24 58Z" fill="#c4161f" />,
    front: <><path d="M31 41c-1-14 6-21 17-21s18 7 17 21c-4-8-9-10-17-10s-13 2-17 10Z" fill="#8f0f17" /><path d="M32 47q16 6 32 0c0 9-6 16-16 16s-16-7-16-16Z" fill="#1d4fb5" /><Eyes y={41} /></>,
  },
  analytics: { // an android with a light bar for eyes
    back: '#cfe9dc', suit: '#17694c', trim: '#f4cf5d', skin: '#b5304a', icon: BarChart3,
    front: <><path d="M31 45c-3-20 5-29 17-29s20 9 17 29l-5-3c0-9-5-13-12-13s-12 4-12 13Z" fill="#17694c" /><rect x="37" y="39.5" width="22" height="5.5" rx="2.7" fill="#f4cf5d" /><path d="M43 53h10" stroke="#74182b" strokeWidth="1.8" strokeLinecap="round" /></>,
  },
  sales: { // long brown hair and a high scarlet collar
    back: '#f7d3da', suit: '#a50f2d', trim: '#ffd5dc', skin: '#f2c6a8', icon: Handshake,
    behind: <path d="M26 74c-4-16-2-58 22-58s26 42 22 58Z" fill="#6b3a22" />,
    front: <><path d="M31 44c-1-17 6-25 17-25s18 8 17 25c-4-6-6-12-10-16-7 0-19 3-24 16Z" fill="#84492b" /><Eyes y={44} /><Smile /><path d="M27 60l15 11-12 5ZM69 60L54 71l12 5Z" fill="#7a0920" /></>,
  },
};

/** The built-in picture for an agent. */
export function Avatar({ id }: { id: string }) {
  if (id === 'jarvis') return (
    <svg viewBox="0 0 96 96" aria-hidden><rect width="96" height="96" fill="#1b1510" /><circle cx="48" cy="48" r="35" fill="none" stroke="#ff7a1f" strokeWidth="2.5" strokeDasharray="34 10" /><circle cx="48" cy="48" r="26" fill="none" stroke="#ffb27a" strokeWidth="1.8" strokeDasharray="6 5" /><circle cx="48" cy="48" r="17" fill="#ff7a1f" /><circle cx="43" cy="42" r="6" fill="#ffd9ba" /></svg>
  );
  const l = LOOKS[id as keyof typeof LOOKS];
  if (!l) return null;
  return (
    <svg viewBox="0 0 96 96" aria-hidden>
      <rect width="96" height="96" fill={l.back} />
      {l.behind}
      <path d="M42 54h12v16H42Z" fill={l.skin} style={{ filter: 'brightness(0.88)' }} />
      <path d="M8 98c0-22 16-30 34-31q6 6 12 0c18 1 34 9 34 31Z" fill={l.suit} />
      <ellipse cx="48" cy="42" rx="16.5" ry="19" fill={l.skin} />
      {l.front}
      <l.icon x={40} y={74} width={16} height={16} color={l.trim} strokeWidth={2.4} />
    </svg>
  );
}
