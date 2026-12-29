import { goalReach, type GoalProgress } from '../../shared/health.js';
import { sourceById } from '../../shared/metrics.js';
import { metric, plural } from './format.js';
import type { Client, ClientSource, Task } from './types.js';

export interface Insight { tone: 'bad' | 'warn' | 'info'; title: string; detail: string; to: string; action: string }
const ORDER = { bad: 0, warn: 1, info: 2 };

/** What needs attention for one client, most urgent first. Every line comes from saved data, so it works without an AI. */
export function clientInsights(i: { client: Client; tasks: Task[]; goals: GoalProgress[]; sources: ClientSource[]; waiting: number; today: string }): Insight[] {
  const at = (tab: string) => `/clients/${i.client.id}/${tab}`;
  const out: Insight[] = [];
  const late = i.tasks.filter((t) => t.status !== 'done' && t.due_date && t.due_date < i.today);
  if (late.length) out.push({ tone: 'bad', title: `${plural(late.length, 'task')} overdue`, detail: late.slice(0, 3).map((t) => t.title).join('; '), to: at('tasks'), action: 'Review tasks' });
  for (const s of i.sources) if (s.last_error) out.push({ tone: 'bad', title: `${sourceById(s.source)?.name} is not syncing`, detail: s.last_error, to: at('data'), action: 'Open integrations' });
  for (const g of i.goals) {
    const src = sourceById(g.source), def = src?.metrics.find((m) => m.key === g.metric);
    if (!src || !def || g.current == null) continue;
    const reach = goalReach(g);
    if (reach < 0.9) out.push({ tone: reach < 0.6 ? 'bad' : 'warn', title: `${src.name} ${def.label.toLowerCase()} behind goal`, detail: `${metric(Number(g.current), def.format)} in 30 days, the goal is ${metric(Number(g.target), def.format)}${def.lowerIsBetter ? ' or lower' : ''}`, to: at('performance'), action: 'See performance' });
  }
  if (i.waiting) out.push({ tone: 'info', title: `${plural(i.waiting, 'draft')} waiting for you`, detail: 'The AI team prepared this. You decide what goes ahead.', to: at('work'), action: 'Review drafts' });
  if (!i.client.brief.trim()) out.push({ tone: 'info', title: 'No client brief', detail: 'Agents read the brief first. Without it they have to guess the goals and tone.', to: at('brief'), action: 'Write the brief' });
  if (!i.sources.length) out.push({ tone: 'info', title: 'No data connected', detail: 'Connect Google Ads, Search Console, GA4 or Clarity to see results here.', to: at('data'), action: 'Connect data' });
  else if (!i.goals.length) out.push({ tone: 'info', title: 'No goals set', detail: 'A goal gives this client a health score and the agents a target.', to: at('performance'), action: 'Add a goal' });
  return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}
export const isFlag = (i: Insight) => i.tone !== 'info';

/** What needs the owner now, in words that can be read aloud. It works without an AI. */
export function needsYou(clients: { name: string; status: string; insights: Insight[] }[], waiting: { title: string }[]): string {
  const flags = clients.filter((c) => c.status !== 'ended').flatMap((c) => c.insights.filter(isFlag).map((i) => ({ ...i, name: c.name }))).sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
  if (!flags.length && !waiting.length) return 'Nothing needs you right now. No drafts are waiting, and no client has a flag.';
  return [
    waiting.length && `${plural(waiting.length, 'draft is', 'drafts are')} waiting for your decision. The newest is: ${waiting[0].title}.`,
    flags.length && `${plural(flags.length, 'flag needs', 'flags need')} a look. ${flags.slice(0, 3).map((f) => `${f.name}: ${f.title}.`).join(' ')}`,
  ].filter(Boolean).join(' ');
}
