import type Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AGENTS, agentById } from '../shared/agents.js';
import { compare, daysAgo, type MetricRow, type SourceId } from '../shared/metrics.js';
import { must } from './http.js';
import { readWebPage } from './web-page.js';

const out = (data: unknown) => JSON.stringify(data);
const sourceEnum = z.enum(['google_ads', 'gsc', 'ga4', 'clarity']);
const uuid = z.string().uuid();
const RECENT = 40;

async function clientContext(db: SupabaseClient, id: string) {
  const [client, goals, sources, tasks, work] = await Promise.all([
    db.from('clients').select('*').eq('id', id).single(),
    db.from('goals').select('source, metric, target').eq('client_id', id),
    db.from('client_sources').select('source, external_name, last_synced_at, last_error').eq('client_id', id),
    db.from('tasks').select('id, title, status, priority, due_date, agent_id').eq('client_id', id).neq('status', 'done').limit(RECENT),
    db.from('work_items').select('agent_id, title, status, feedback, created_at').eq('client_id', id).order('created_at', { ascending: false }).limit(25),
  ]);
  return {
    client: must(client), goals_for_30_days: must(goals), data_sources: must(sources), open_tasks: must(tasks),
    recent_drafts_and_owner_decisions: must(work),
  };
}

async function performance(db: SupabaseClient, clientId: string, source: SourceId, days: number, detail: boolean) {
  const rows: MetricRow[] = [];
  for (let from = 0; ; from += 1000) { // the API returns at most 1,000 rows at a time
    const page = must(await db.from('metric_daily').select('*').eq('client_id', clientId).eq('source', source)
      .gte('date', daysAgo(days * 2 + 5)).order('date').order('metric').range(from, from + 999)) as MetricRow[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const summary = compare(rows, source, days);
  if (!summary) return { source, note: 'There is no data for this source. It may not be connected. Do not estimate figures.' };
  const snap = detail ? (await db.from('source_snapshots').select('captured_at, payload').eq('client_id', clientId).eq('source', source).maybeSingle()).data : null;
  return { source, ...summary, metrics: summary.metrics.map(({ key, label, current, previous, change }) => ({ key, label, current, previous, change_percent: change == null ? null : Number((change * 100).toFixed(1)) })), detail: snap };
}

export interface ToolContext {
  db: SupabaseClient;
  agentId: string;
  jobId?: string;
  /** Fixed by the server. An agent working on one client cannot reach another. */
  client: { id: string; website: string } | null;
}

const draftFields = {
  title: z.string().min(3).max(200).describe('What changes and where, in plain words'),
  summary: z.string().max(600).describe('Two sentences at most: the evidence, then the expected effect'),
  content: z.string().min(1).max(40_000).describe('The finished work in Markdown, ready to use'),
  category: z.string().max(60).describe('For example: negative keywords, title and meta, social post, follow-up email'),
  impact: z.number().int().min(1).max(5), effort: z.number().int().min(1).max(5),
};

function saveDraft(c: ToolContext, clientId: string | null) {
  return async (d: { title: string; summary: string; content: string; category: string; impact: number; effort: number; lead_id?: string }) => {
    const row = must(await c.db.from('work_items').insert({ ...d, agent_id: c.agentId, client_id: clientId, job_id: c.jobId ?? null }).select('id').single());
    return out({ saved: true, id: row.id, status: 'waiting for the owner to approve' });
  };
}

const webSearch: Anthropic.Beta.Messages.BetaWebSearchTool20260318 = { type: 'web_search_20260318', name: 'web_search', max_uses: 6, allowed_callers: ['direct'] };

/** Tools for an agent working on one client. */
export function clientTools(c: ToolContext & { client: { id: string; website: string } }) {
  const { db, client } = c;
  return [
    betaZodTool({
      name: 'get_client', description: 'The client profile, brief, goals, data sources, open tasks, and past drafts with the owner\'s decisions and feedback. Call this first.',
      inputSchema: z.object({}), run: async () => out(await clientContext(db, client.id)),
    }),
    betaZodTool({
      name: 'get_performance', description: 'Real figures for one data source: totals for the period against the period before, plus campaign, query, page or channel detail.',
      inputSchema: z.object({ source: sourceEnum, days: z.number().int().min(7).max(45).default(30) }),
      run: async ({ source, days }) => out(await performance(db, client.id, source, days, true)),
    }),
    betaZodTool({
      name: 'read_web_page', description: `Reads a live page on the client's website${client.website ? ` (${client.website})` : ' (none is saved for this client)'}: title, meta description, headings, schema, links and text.`,
      inputSchema: z.object({ url: z.string().url() }),
      run: async ({ url }) => {
        if (!client.website) throw new Error('No website is saved for this client.');
        return out(await readWebPage(url, client.website));
      },
    }),
    betaZodTool({
      name: 'save_draft', description: 'Saves one finished piece of work for the owner to approve. Nothing goes live from here. Use one call for each separate change.',
      inputSchema: z.object(draftFields), run: saveDraft(c, client.id),
    }),
    webSearch,
  ];
}

export function salesTools(c: ToolContext) {
  const { db } = c;
  return [
    betaZodTool({
      name: 'list_leads', description: 'Open leads in the pipeline, newest first, with the drafts already written for them.', inputSchema: z.object({}),
      run: async () => {
        const [leads, drafts] = await Promise.all([
          db.from('leads').select('*').in('stage', ['new', 'contacted', 'proposal']).order('created_at', { ascending: false }).limit(RECENT),
          db.from('work_items').select('lead_id, title, status, feedback, created_at').eq('agent_id', 'sales').order('created_at', { ascending: false }).limit(RECENT),
        ]);
        return out({ leads: must(leads), past_drafts: must(drafts) });
      },
    }),
    betaZodTool({
      name: 'score_lead', description: 'Saves a score from 0 to 100 with a one-line reason.',
      inputSchema: z.object({ lead_id: uuid, score: z.number().int().min(0).max(100), reason: z.string().max(300) }),
      run: async ({ lead_id, score, reason }) => {
        must(await db.from('leads').update({ score, score_reason: reason }).eq('id', lead_id).select('id').single());
        return out({ saved: true });
      },
    }),
    betaZodTool({
      name: 'save_draft', description: 'Saves a follow-up or proposal for the owner to approve and send.',
      inputSchema: z.object({ ...draftFields, lead_id: uuid }), run: saveDraft(c, null),
    }),
    webSearch,
  ];
}

/** Jarvis can see the whole agency and hand out work. Approving stays with the owner. */
export function jarvisTools(c: ToolContext, queue: ((agentId: string, clientId: string | null, instruction: string) => Promise<string>) | null) {
  const { db } = c;
  const tools = [
    betaZodTool({
      name: 'get_agency_overview', description: 'All clients with IDs, plus counts of open tasks, drafts waiting for approval, leads by stage, and recent agent runs.', inputSchema: z.object({}),
      run: async () => {
        const [clients, tasks, pending, leads, jobs, sources] = await Promise.all([
          db.from('clients').select('id, name, industry, status, services, monthly_value, website').order('name').limit(200),
          db.from('tasks').select('id, client_id, title, status, priority, due_date, agent_id').neq('status', 'done').order('due_date').limit(80),
          db.from('work_items').select('id, client_id, agent_id, title, impact, effort, created_at').eq('status', 'pending').order('impact', { ascending: false }).limit(60),
          db.from('leads').select('id, name, company, stage, value, score').in('stage', ['new', 'contacted', 'proposal']).limit(60),
          db.from('agent_jobs').select('agent_id, client_id, status, error, created_at, finished_at').order('created_at', { ascending: false }).limit(20),
          db.from('client_sources').select('client_id, source, last_synced_at, last_error'),
        ]);
        return out({ clients: must(clients), open_tasks: must(tasks), waiting_for_approval: must(pending), open_leads: must(leads), recent_agent_runs: must(jobs), data_sources: must(sources) });
      },
    }),
    betaZodTool({
      name: 'get_client', description: 'Full detail for one client: brief, goals, notes, open tasks and past drafts with decisions.',
      inputSchema: z.object({ client_id: uuid }), run: async ({ client_id }) => out(await clientContext(db, client_id)),
    }),
    betaZodTool({
      name: 'get_performance', description: 'Real figures for one client and one data source against the period before. Ask for detail only when you need campaigns, queries or pages.',
      inputSchema: z.object({ client_id: uuid, source: sourceEnum, days: z.number().int().min(7).max(45).default(30), detail: z.boolean().default(false) }),
      run: async ({ client_id, source, days, detail }) => out(await performance(db, client_id, source, days, detail)),
    }),
    betaZodTool({
      name: 'read_draft', description: 'The full text of one draft.', inputSchema: z.object({ draft_id: uuid }),
      run: async ({ draft_id }) => out(must(await db.from('work_items').select('*').eq('id', draft_id).single())),
    }),
  ];
  if (!queue) return tools;
  return [...tools,
    betaZodTool({
      name: 'create_task', description: 'Adds a task. Leave client_id empty for agency work.',
      inputSchema: z.object({ client_id: uuid.nullable(), title: z.string().min(3).max(300), details: z.string().max(4000).default(''), priority: z.enum(['low', 'medium', 'high']).default('medium'), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
      run: async (t) => out(must(await db.from('tasks').insert({ ...t, created_by: 'jarvis' }).select('id').single())),
    }),
    betaZodTool({
      name: 'update_task', description: 'Changes the status, priority or due date of a task.',
      inputSchema: z.object({ task_id: uuid, status: z.enum(['open', 'in_progress', 'done']).optional(), priority: z.enum(['low', 'medium', 'high']).optional(), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
      run: async ({ task_id, ...patch }) => out(must(await db.from('tasks').update(patch).eq('id', task_id).select('id, title, status, priority, due_date').single())),
    }),
    betaZodTool({
      name: 'add_lead', description: 'Adds a lead to the pipeline. Use only details the owner gave you.',
      inputSchema: z.object({ name: z.string().min(1).max(200), company: z.string().max(200).default(''), email: z.string().max(200).default(''), phone: z.string().max(60).default(''), website: z.string().max(300).default(''), interest: z.string().max(500).default(''), notes: z.string().max(4000).default('') }),
      run: async (l) => out(must(await db.from('leads').insert(l).select('id').single())),
    }),
    betaZodTool({
      name: 'run_agent', description: `Starts a specialist in the background. Its drafts appear in Approvals, usually within a few minutes. Agents: ${AGENTS.filter((a) => a.id !== 'jarvis').map((a) => `${a.id} (${a.role})`).join('; ')}. Every agent except sales needs a client_id.`,
      inputSchema: z.object({ agent_id: z.enum(['google_ads', 'seo', 'meta_ads', 'content', 'web', 'analytics', 'sales']), client_id: uuid.nullable(), instruction: z.string().min(5).max(2000).describe('A specific brief: what to look at and what to deliver') }),
      run: async ({ agent_id, client_id, instruction }) => {
        if (agentById(agent_id)!.perClient && !client_id) throw new Error('This agent needs a client_id.');
        return out({ started: true, job_id: await queue(agent_id, agent_id === 'sales' ? null : client_id, instruction) });
      },
    }),
  ];
}

