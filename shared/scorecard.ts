import type { Agent } from './agents.js';
import { goalReach, type GoalProgress } from './health.js';

export const SCORE_DAYS = 30;
/** What counts as good for each part. */
export const AIM = { onTime: 0.9, approved: 0.8 };
const WEIGHT = { kpis: 60, onTime: 20, approved: 20 };

export interface ScoreTask { agent_id: string | null; client_id: string | null; status: string; due_date: string | null; done_at?: string | null }
export interface ScoreDraft { agent_id: string; client_id: string | null; status: string; decided_at: string | null }
export interface Scorecard {
  agent_id: string;
  /** 0 to 100, or null when there is nothing to measure yet. */
  score: number | null;
  kpis: GoalProgress[]; onTarget: number;
  openTasks: number; overdue: number;
  /** Share of tasks with a due date that were finished in time, from 0 to 1. Late open tasks count against it. */
  onTime: number | null;
  waiting: number; decided: number;
  /** Share of the drafts decided in the period that the owner accepted, from 0 to 1. */
  approved: number | null;
}

/** An agent's results. Parts with no data are left out, so nobody loses points for work that was never given. */
export function scorecard(agent: Agent, d: { goals: GoalProgress[]; tasks: ScoreTask[]; drafts: ScoreDraft[] }, today: string, since: string): Scorecard {
  const kpis = d.goals.filter((g) => (agent.data as string[]).includes(g.source));
  const measured = kpis.filter((g) => g.current != null);
  const open = d.tasks.filter((t) => t.agent_id === agent.id && t.status !== 'done');
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length;
  const finished = d.tasks.filter((t) => t.agent_id === agent.id && t.status === 'done' && t.due_date && t.done_at && t.done_at >= since);
  const inTime = finished.filter((t) => t.done_at!.slice(0, 10) <= t.due_date!).length, due = finished.length + overdue;
  const drafts = d.drafts.filter((w) => w.agent_id === agent.id);
  const decided = drafts.filter((w) => w.status !== 'pending' && w.decided_at && w.decided_at >= since);
  const onTime = due ? inTime / due : null;
  const approved = decided.length ? decided.filter((w) => w.status !== 'rejected').length / decided.length : null;
  const progress = measured.length ? measured.reduce((n, g) => n + Math.min(1, goalReach(g)), 0) / measured.length : null;
  const parts = ([[progress, WEIGHT.kpis], [onTime, WEIGHT.onTime], [approved, WEIGHT.approved]] as const).filter(([v]) => v != null);
  const total = parts.reduce((n, [, w]) => n + w, 0);
  return {
    agent_id: agent.id, score: total ? Math.round(parts.reduce((n, [v, w]) => n + v! * w, 0) / total * 100) : null,
    kpis, onTarget: measured.filter((g) => goalReach(g) >= 1).length,
    openTasks: open.length, overdue, onTime, waiting: drafts.filter((w) => w.status === 'pending').length, decided: decided.length, approved,
  };
}
