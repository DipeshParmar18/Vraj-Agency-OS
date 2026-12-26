import { sourceById } from './metrics.js';

/** A goal with the real total for the latest 30 days of data, or null when there is none. */
export interface GoalProgress { client_id: string; source: string; metric: string; target: number; current: number | null }

export interface HealthInput {
  tasks: { status: string; due_date: string | null }[];
  goals: GoalProgress[];
  sources: { last_error: string }[];
  brief: string;
  today: string;
}
export interface Health { score: number | null; label: 'Healthy' | 'Watch' | 'At risk' | 'Not enough data'; reasons: string[] }

/** How much of the goal is reached: 1 means the goal is met. */
export function goalReach(g: GoalProgress) {
  const lower = sourceById(g.source)?.metrics.find((x) => x.key === g.metric)?.lowerIsBetter;
  const now = Number(g.current ?? 0), target = Number(g.target);
  return lower ? target / Math.max(now, 0.01) : now / target;
}

/** A plain, explainable score: starts at 100 and loses points for named reasons. */
export function clientHealth(i: HealthInput): Health {
  const reasons: string[] = [];
  let score = 100;
  let measured = 0;
  for (const g of i.goals) {
    const m = sourceById(g.source)?.metrics.find((x) => x.key === g.metric);
    if (!m || g.current == null) continue;
    measured++;
    const reach = goalReach(g);
    if (reach < 0.9) {
      score -= reach < 0.6 ? 25 : 12;
      reasons.push(`${sourceById(g.source)?.name} ${m.label.toLowerCase()} is behind goal`);
    }
  }
  const overdue = i.tasks.filter((t) => t.status !== 'done' && t.due_date && t.due_date < i.today).length;
  if (overdue) { score -= Math.min(30, overdue * 10); reasons.push(`${overdue} overdue ${overdue === 1 ? 'task' : 'tasks'}`); }
  const broken = i.sources.filter((s) => s.last_error).length;
  if (broken) { score -= 15; reasons.push('A data source is failing to sync'); }
  if (!i.brief.trim()) { score -= 10; reasons.push('No client brief'); }
  if (!measured) return { score: null, label: 'Not enough data', reasons: [...reasons, 'Connect data and set a goal to get a score'] };
  score = Math.max(0, score);
  return { score, label: score >= 75 ? 'Healthy' : score >= 50 ? 'Watch' : 'At risk', reasons };
}
