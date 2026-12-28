import { ArrowUpRight, CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import type { Insight } from '../lib/insights.js';

const ICON = { bad: CircleAlert, warn: TriangleAlert, info: Info };
const NAME = { bad: 'Critical', warn: 'Watch', info: 'To do' };
export const InsightList = ({ items }: { items: Insight[] }) => (
  <ul className="insights">{items.map((i) => {
    const Icon = ICON[i.tone];
    return <li key={i.title} className={i.tone}><Icon size={19} aria-label={NAME[i.tone]} /><div><b>{i.title}</b><p>{i.detail}</p></div><Link to={i.to}>{i.action}<ArrowUpRight size={15} aria-hidden /></Link></li>;
  })}</ul>
);
