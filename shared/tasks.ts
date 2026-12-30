import type { AgentId } from './agents.js';

export type TaskStage = 'open' | 'in_progress' | 'review' | 'approved' | 'done';
/** The path of a task, in order. */
export const TASK_STAGES: { id: TaskStage; name: string; hint: string }[] = [
  { id: 'open', name: 'To do', hint: 'Not started' },
  { id: 'in_progress', name: 'In progress', hint: 'Being worked on' },
  { id: 'review', name: 'Review', hint: 'Ready for you to check' },
  { id: 'approved', name: 'Approved', hint: 'You agreed, now put it live' },
  { id: 'done', name: 'Done', hint: 'Live and finished' },
];
export const stageName = (id: string) => TASK_STAGES.find((s) => s.id === id)?.name ?? id;
export const nextStage = (id: TaskStage) => TASK_STAGES[TASK_STAGES.findIndex((s) => s.id === id) + 1];

interface Handed { status: string; claude_asked_at?: string | null; claude_taken?: boolean }
/** The task waits until Claude's next hourly look. */
export const claudeQueued = (t: Handed) => (t.status === 'open' || t.status === 'in_progress') && Boolean(t.claude_asked_at) && !t.claude_taken;
/** Claude is on the task. After an hour and a half without a result, it can be started again. */
export const claudeWorks = (t: Handed) => t.status === 'in_progress' && Boolean(t.claude_taken && t.claude_asked_at) && Date.now() - Date.parse(t.claude_asked_at!) < 90 * 60_000;

/** The first tasks of a new project: [title, days until due, priority]. */
type Starter = [string, number, 'high' | 'medium' | 'low'];
const FIRST: Starter[] = [['Write the client brief: goals, customers, tone and limits', 1, 'high'], ['Connect the client\'s accounts and data', 3, 'high']];
const BY_SERVICE: Partial<Record<AgentId, Starter[]>> = {
  google_ads: [['Check conversion tracking in Google Ads', 3, 'high'], ['Review search terms and wasted spend', 5, 'medium'], ['Plan campaigns, keywords and budget', 7, 'medium']],
  seo: [['Audit the website and prepare the SEO plan', 5, 'high'], ['Choose target keywords for the main pages', 7, 'medium'], ['Fix titles, descriptions and headings on the main pages', 10, 'medium']],
  meta_ads: [['Check the Meta Pixel and the ad account setup', 3, 'high'], ['Plan the first creative test', 7, 'medium']],
  content: [['Plan the first month of content', 7, 'medium'], ['Write the first article', 10, 'medium']],
  social: [['Review the social profiles and write new bios', 4, 'high'], ['Plan the first month of posts', 7, 'medium'], ['Write the first week of posts with Muse prompts', 10, 'medium']],
  web: [['Review the main pages and list the fixes', 5, 'medium'], ['Improve the main landing page', 12, 'medium']],
  analytics: [['Check GA4 key events and Clarity', 4, 'high'], ['Set goals and record today\'s numbers', 7, 'medium']],
};

/** Starter tasks for a client, based on the services it buys. */
export function starterTasks(clientId: string, services: string[], due: (days: number) => string) {
  const row = (agent_id: string | null) => ([title, days, priority]: Starter) => ({ client_id: clientId, agent_id, title, details: '', priority, due_date: due(days) });
  return [...FIRST.map(row(null)), ...services.flatMap((s) => (BY_SERVICE[s as AgentId] ?? []).map(row(s)))];
}
