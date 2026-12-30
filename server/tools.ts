import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { agentById, SPECIALISTS, type AgentId } from '../shared/agents.js';
import type { GoalProgress } from '../shared/health.js';
import { SCORE_DAYS, scorecard } from '../shared/scorecard.js';
import { TASK_STAGES, type TaskStage } from '../shared/tasks.js';
import { balanceOf, invoiceTotals, proposalTotals, type Agreement, type Invoice, type Payment, type Proposal } from '../shared/deals.js';
import { BUSINESS_TYPES, placeLead, webLead, type Place } from '../shared/places.js';
import { FINDINGS, hasContact, PARTS, scoreLead, verdict } from '../shared/sales.js';
import { compare, daysAgo, type MetricRow, type SourceId } from '../shared/metrics.js';
import { tool } from './ai.js';
import { HttpError } from './env.js';
import { must } from './http.js';
import { knownLeads } from './leads.js';
import { findPlaces, webAddress } from './places.js';
import { checkLeadSite } from './site-check.js';
import { readWebPage } from './web-page.js';
import { reportForAgent, websiteReport } from './website-report.js';

const out = (data: unknown) => JSON.stringify(data);
const sourceEnum = z.enum(['google_ads', 'gsc', 'ga4', 'clarity']);
const uuid = z.string().uuid();
const specialist = z.enum(SPECIALISTS.map((a) => a.id) as [AgentId, ...AgentId[]]);
const RECENT = 40;
const level = z.number().int().min(0).max(2);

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
  /** The task this work is for. Leads found for it are shown with it. */
  taskId?: string | null;
  /** True when the agent runs in an app that can search the web. Without that, a model could only make businesses up. */
  web?: boolean;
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

/** Changes a draft from the same run, after the senior check. A draft that the owner has decided on stays as it is. */
export const improveDraft = (db: SupabaseClient, jobId: string) => tool({
  name: 'improve_draft', description: 'Replaces one of your drafts from this run with a better version. Send the complete new text.',
  inputSchema: z.object({ draft_id: uuid, title: draftFields.title, summary: draftFields.summary, content: draftFields.content }),
  run: async ({ draft_id, ...better }) => {
    if (!must(await db.from('work_items').update(better).eq('id', draft_id).eq('job_id', jobId).eq('status', 'pending').select('id')).length) throw new Error('That draft is not one of yours from this run, or the owner has already decided on it.');
    return out({ saved: true });
  },
});

/** Tools for an agent working on one client. */
export function clientTools(c: ToolContext & { client: { id: string; website: string } }) {
  const { db, client } = c;
  return [
    tool({
      name: 'get_client', description: 'The client profile, brief, goals, data sources, open tasks, and past drafts with the owner\'s decisions and feedback. Call this first.',
      inputSchema: z.object({}), run: async () => out(await clientContext(db, client.id)),
    }),
    tool({
      name: 'get_performance', description: 'Real figures for one data source: totals for the period against the period before, plus campaign, query, page or channel detail.',
      inputSchema: z.object({ source: sourceEnum, days: z.number().int().min(7).max(45).default(30) }),
      run: async ({ source, days }) => out(await performance(db, client.id, source, days, true)),
    }),
    tool({
      name: 'read_web_page', description: `Reads a live page on the client's website${client.website ? ` (${client.website})` : ' (none is saved for this client)'}: title, meta description, headings, schema, links and text.`,
      inputSchema: z.object({ url: z.string().url() }),
      run: async ({ url }) => {
        if (!client.website) throw new Error('No website is saved for this client.');
        return out(await readWebPage(url, client.website));
      },
    }),
    tool({
      name: 'check_website', description: 'Checks the client\'s whole website: robots.txt, sitemap and up to 15 pages. Returns the problems with the pages they are on, and what it could not check. Call it before any audit, SEO plan or website work, and report only problems that it or read_web_page shows. A check from the last day is reused.',
      inputSchema: z.object({}), run: async () => out(reportForAgent(await websiteReport(db, client, true))),
    }),
    tool({
      name: 'save_draft', description: 'Saves one finished piece of work for the owner to approve. Nothing goes live from here. Use one call for each separate change.',
      inputSchema: z.object(draftFields), run: saveDraft(c, client.id),
    }),
  ];
}

const SEARCHES = 5, NEW_LEADS = 100, BATCH = 25; // for each run, to be fair to the free map service and to the owner's time

interface Found { place: Place; type: string; area: string }
/** What one run has searched for, found and added. */
export interface SearchMemory {
  /** Records more searches or new leads, and returns how many there are now. */
  count(kind: 'search' | 'lead', more?: number): Promise<number>;
  keep(places: Place[], type: string, area: string): Promise<void>;
  find(businessId: string): Promise<Found | undefined>;
}
/** For a run that stays inside one server call. */
function runMemory(): SearchMemory {
  const found = new Map<string, Found>(), counts = { search: 0, lead: 0 };
  return {
    count: async (kind, more = 1) => (counts[kind] += more),
    keep: async (places, type, area) => { for (const place of places) found.set(place.id, { place, type, area }); },
    find: async (id) => found.get(id),
  };
}

const webFind = z.object({
  company: z.string().trim().min(2).max(200),
  source_url: z.string().url().max(500).refine((u) => /^https?:/i.test(u), 'Use a web address.').describe('The page where you read these details'),
  city: z.string().max(100).default(''), phone: z.string().max(60).default(''), email: z.union([z.literal(''), z.email()]).default(''), website: z.string().max(300).default(''),
  contact: z.string().max(200).default('').describe('The owner or manager and their role, if a page names them'),
  interest: z.string().max(200).describe('The agency service that may fit'),
  seen: z.string().max(500).default('').describe('What you saw that shows a need, in one line'),
  score: z.object({ need: level, pay: level, reach: level, fit: level, timing: level, reason: z.string().max(300) }).optional().describe('The same levels as score_lead. Leave out when you have no evidence yet'),
});

/** Saves businesses that an agent read about on real pages. It never saves the same business twice. */
const saveWebLeads = (c: ToolContext, memory: SearchMemory) => tool({
  name: 'save_web_leads', description: `Saves businesses you found on web pages as new leads, up to ${BATCH} in one call and ${NEW_LEADS} for each run. The owner sees them at once, with the page each one came from. Save only real businesses and details you read on source_url or their own website, and leave a field empty when you did not see it. Each needs a phone, email or website. Businesses that are already leads are skipped.`,
  inputSchema: z.object({ leads: z.array(webFind).min(1).max(BATCH) }),
  run: async ({ leads }) => {
    const known = await knownLeads(c.db), skipped: { company: string; reason: string }[] = [], fresh: object[] = [];
    for (const { score, interest, ...w } of leads) {
      const row = webLead({ ...w, website: webAddress(w.website) }, daysAgo(0));
      if (known.has(row)) { skipped.push({ company: w.company, reason: 'This business is already a lead.' }); continue; }
      if (!hasContact(row) && !row.website) { skipped.push({ company: w.company, reason: 'It has no phone, email or website.' }); continue; }
      known.add(row);
      const { reason, ...levels } = score ?? { reason: '', need: 0, pay: 0, reach: 0, fit: 0, timing: 0 };
      const scored = score ? scoreLead({ ...levels, reach: hasContact(row) ? levels.reach : 0 }, reason) : { score: null, score_reason: '' };
      fresh.push({ ...row, interest, ...scored, task_id: c.taskId ?? null });
    }
    if (!fresh.length) return out({ saved: [], skipped });
    if (await memory.count('lead', fresh.length) > NEW_LEADS) throw new Error(`A run can save ${NEW_LEADS} leads at most, and this would be more. Nothing from this call was saved.`);
    const saved = must(await c.db.from('leads').insert(fresh).select('id, company, score')) as { id: string; company: string; score: number | null }[];
    return out({ saved: saved.map(({ id, ...l }) => ({ lead_id: id, ...l })), skipped });
  },
});

export function salesTools(c: ToolContext, memory = runMemory()) {
  const { db } = c;
  return [
    ...(c.web ? [saveWebLeads(c, memory)] : []),
    tool({
      name: 'list_leads', description: 'Open leads in the pipeline, newest first, with the drafts already written for them.', inputSchema: z.object({}),
      run: async () => {
        const [leads, drafts] = await Promise.all([
          // Contact details stay out, because the free AI service may keep what it reads.
          db.from('leads').select('id, name, company, website, interest, stage, value, score, score_reason, notes, created_at, email, phone').in('stage', ['new', 'contacted', 'proposal']).order('created_at', { ascending: false }).limit(RECENT),
          db.from('work_items').select('lead_id, title, status, feedback, created_at').eq('agent_id', 'sales').order('created_at', { ascending: false }).limit(RECENT),
        ]);
        return out({ leads: must(leads).map(({ email, phone, ...l }) => ({ ...l, has_contact: hasContact({ email, phone }), standing: verdict({ ...l, email, phone })?.label ?? 'Not scored' })), past_drafts: must(drafts) });
      },
    }),
    tool({
      name: 'find_businesses', description: `Searches a free public map for businesses of one type in one city, up to about 25 km from its centre. Coverage is partial, and a missing website may only be missing from the map. At most ${SEARCHES} searches for each run.`,
      inputSchema: z.object({ type: z.string().min(2).max(60).describe(`Best results with one of: ${Object.keys(BUSINESS_TYPES).join(', ')}. Other words are looked for in business names.`), city: z.string().min(2).max(100) }),
      run: async ({ type, city }) => {
        if (await memory.count('search') > SEARCHES) throw new Error('That is enough searches for this run. Work with what you found.');
        const { area, places: all } = await findPlaces(type, city).catch((e) => { throw c.web && e instanceof HttpError && e.status === 503 ? new Error(`${e.message} Do not wait for it: search the web instead, and save what you find with save_web_leads.`) : e; });
        const places = all.slice(0, RECENT);
        await memory.keep(places, type, area);
        // Contact details stay out here too. They are added when the lead is saved.
        return out({ area, businesses: places.map((p) => ({ business_id: p.id, name: p.name, website: p.website, address: p.address, has_phone: Boolean(p.phone), has_email: Boolean(p.email) })) });
      },
    }),
    tool({
      name: 'add_found_lead', description: `Saves a business from find_businesses as a new lead, with its contact details. At most ${NEW_LEADS} for each run.`,
      inputSchema: z.object({ business_id: z.string().max(60), interest: z.string().max(200).describe('The agency service that may fit') }),
      run: async ({ business_id, interest }) => {
        const hit = await memory.find(business_id);
        if (!hit) throw new Error('Use a business_id that find_businesses returned.');
        const row = placeLead(hit.place, hit.type, hit.area, daysAgo(0));
        if ((await knownLeads(db)).has(row)) return out({ saved: false, reason: 'This business is already a lead.' });
        if (await memory.count('lead') > NEW_LEADS) throw new Error('That is enough new leads for this run.');
        const { id } = must(await db.from('leads').insert({ ...row, interest, task_id: c.taskId ?? null }).select('id').single());
        return out({ saved: true, lead_id: id });
      },
    }),
    tool({
      name: 'check_lead_website', description: 'Opens the first page of a lead\'s website and saves the problems it finds in the lead\'s notes. It reads the page code only, so it cannot judge design or speed.',
      inputSchema: z.object({ lead_id: uuid }),
      run: async ({ lead_id }) => {
        const { ids } = await checkLeadSite(db, lead_id, daysAgo(0));
        return out({ found: ids.map((id) => ({ problem: FINDINGS[id].label, service: FINDINGS[id].service })) });
      },
    }),
    tool({
      name: 'score_lead', description: `Scores a lead by the agency's standard. Pick 0, 1 or 2 for each part, and pick 0 when you do not know. ${PARTS.map((p) => `${p.id}: ${p.levels.map((l, i) => `${i} = ${l}`).join('; ')}`).join('. ')}.`,
      inputSchema: z.object({ lead_id: uuid, need: level, pay: level, reach: level, fit: level, timing: level, reason: z.string().max(300).describe('One line: the evidence') }),
      run: async ({ lead_id, reason, ...levels }) => {
        const lead = must(await db.from('leads').select('email, phone').eq('id', lead_id).single());
        const row = scoreLead({ ...levels, reach: hasContact(lead) ? levels.reach : 0 }, reason);
        must(await db.from('leads').update(row).eq('id', lead_id).select('id').single());
        return out({ saved: true, score: row.score, standing: verdict({ ...row, ...lead } as Parameters<typeof verdict>[0]) });
      },
    }),
    tool({
      name: 'save_draft', description: 'Saves a follow-up or proposal for the owner to approve and send.',
      inputSchema: z.object({ ...draftFields, lead_id: uuid }), run: saveDraft(c, null),
    }),
  ];
}

/** Jarvis can see the whole agency and hand out work. Approving stays with the owner. */
export function jarvisTools(c: ToolContext, queue: ((agentId: string, clientId: string | null, instruction: string) => Promise<string>) | null) {
  const { db } = c;
  const tools = [
    tool({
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
    tool({
      name: 'get_client', description: 'Full detail for one client: brief, goals, notes, open tasks and past drafts with decisions.',
      inputSchema: z.object({ client_id: uuid }), run: async ({ client_id }) => out(await clientContext(db, client_id)),
    }),
    tool({
      name: 'get_performance', description: 'Real figures for one client and one data source against the period before. Ask for detail only when you need campaigns, queries or pages.',
      inputSchema: z.object({ client_id: uuid, source: sourceEnum, days: z.number().int().min(7).max(45).default(30), detail: z.boolean().default(false) }),
      run: async ({ client_id, source, days, detail }) => out(await performance(db, client_id, source, days, detail)),
    }),
    tool({
      name: 'get_deals_and_money', description: 'Open proposals, agreements, and unpaid invoices with the days each is late. Only the owner can send, sign, issue or record a payment, so say what to do and on which page: Proposals, Agreements, Invoices or Payments.', inputSchema: z.object({}),
      run: async () => {
        const [proposals, agreements, invoices, payments] = await Promise.all([
          db.from('proposals').select('*').in('status', ['draft', 'sent']).order('created_at', { ascending: false }).limit(RECENT),
          db.from('agreements').select('client_id, title, status, start_date, end_date').in('status', ['draft', 'sent', 'signed']).order('end_date').limit(100),
          db.from('invoices').select('*').in('status', ['draft', 'issued']).order('created_at', { ascending: false }).limit(1000),
          db.from('payments').select('*').order('paid_on', { ascending: false }).limit(1000),
        ]);
        const paid = must(payments) as Payment[];
        // Addresses, tax numbers and payment details stay out, because the free AI service may keep what it reads.
        return out({
          open_proposals: (must(proposals) as Proposal[]).map((p) => ({ for: p.to_name, title: p.title, status: p.status, sent_on: p.sent_on, valid_until: p.valid_until, price: proposalTotals(p.items) })),
          agreements: must(agreements) as Partial<Agreement>[],
          invoices: (must(invoices) as Invoice[]).map((i) => ({ i, b: balanceOf(i, paid, daysAgo(0)) })).filter(({ i, b }) => i.status === 'draft' || b.due > 0)
            .map(({ i, b }) => ({ client_id: i.client_id, number: i.number || null, status: b.state, due_date: i.due_date, total: invoiceTotals(i).total, still_to_pay: b.due, days_late: b.daysLate, last_reminded_on: i.last_reminded_on })),
        });
      },
    }),
    tool({
      name: 'read_draft', description: 'The full text of one draft.', inputSchema: z.object({ draft_id: uuid }),
      run: async ({ draft_id }) => out(must(await db.from('work_items').select('*').eq('id', draft_id).single())),
    }),
    tool({
      name: 'get_team_scorecards', description: `How each agent is doing over the last ${SCORE_DAYS} days: score out of 100, client goals on target, open and overdue tasks, drafts waiting, and the share the owner approved. Null means there is nothing to measure yet.`, inputSchema: z.object({}),
      run: async () => {
        const since = new Date(Date.now() - SCORE_DAYS * 86_400_000).toISOString();
        const [team, goals, tasks, pending, decided] = await Promise.all([
          db.from('agent_settings').select('agent_id, name, enabled, schedule'), db.rpc('goal_progress'),
          db.from('tasks').select('agent_id, client_id, status, due_date, done_at').order('created_at', { ascending: false }).limit(1000),
          db.from('work_items').select('agent_id, client_id, status, decided_at').eq('status', 'pending').limit(1000),
          db.from('work_items').select('agent_id, client_id, status, decided_at').neq('status', 'pending').gte('decided_at', since).limit(1000),
        ]);
        const data = { goals: must(goals) as GoalProgress[], tasks: must(tasks), drafts: [...must(pending), ...must(decided)] };
        return out(SPECIALISTS.map((a) => {
          const { kpis, onTarget, onTime, approved, ...rest } = scorecard(a, data, daysAgo(0), since), own = must(team).find((t) => t.agent_id === a.id);
          const percent = (n: number | null) => (n == null ? null : Math.round(n * 100));
          return { ...rest, name: own?.name || a.name, service: a.service, switched_on: own?.enabled, schedule: own?.schedule, goals: kpis.length, goals_on_target: onTarget, tasks_on_time_percent: percent(onTime), approved_percent: percent(approved) };
        }));
      },
    }),
  ];
  if (!queue) return tools;
  return [...tools,
    tool({
      name: 'create_task', description: 'Adds a task and gives it to an agent. Leave client_id empty for agency work, and agent_id empty when the owner has to do it. This only adds it to the list: use run_agent to start work now.',
      inputSchema: z.object({ client_id: uuid.nullable(), agent_id: specialist.nullable(), title: z.string().min(3).max(300), details: z.string().max(4000).default(''), priority: z.enum(['low', 'medium', 'high']).default('medium'), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
      run: async (t) => out(must(await db.from('tasks').insert({ ...t, created_by: 'jarvis' }).select('id').single())),
    }),
    tool({
      name: 'update_task', description: 'Changes the stage, priority, due date or agent of a task. The stages are open (to do), in_progress, review (ready for the owner to check), approved and done. Move a task to approved or done only when the owner says so.',
      inputSchema: z.object({ task_id: uuid, agent_id: specialist.optional(), status: z.enum(TASK_STAGES.map((s) => s.id) as [TaskStage, ...TaskStage[]]).optional(), priority: z.enum(['low', 'medium', 'high']).optional(), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
      run: async ({ task_id, ...patch }) => out(must(await db.from('tasks').update(patch).eq('id', task_id).select('id, title, agent_id, status, priority, due_date').single())),
    }),
    tool({
      name: 'add_lead', description: 'Adds a lead to the pipeline. Use only details the owner gave you.',
      inputSchema: z.object({ name: z.string().min(1).max(200), company: z.string().max(200).default(''), email: z.string().max(200).default(''), phone: z.string().max(60).default(''), website: z.string().max(300).default(''), interest: z.string().max(500).default(''), notes: z.string().max(4000).default('') }),
      run: async (l) => out(must(await db.from('leads').insert(l).select('id').single())),
    }),
    tool({
      name: 'run_agent', description: `Starts a specialist in the background. Its drafts appear in Approvals, usually within a few minutes. Agents: ${SPECIALISTS.map((a) => `${a.id} (${a.service}: ${a.role})`).join('; ')}. Every agent except sales needs a client_id.`,
      inputSchema: z.object({ agent_id: specialist, client_id: uuid.nullable(), instruction: z.string().min(5).max(2000).describe('A specific brief: what to look at and what to deliver') }),
      run: async ({ agent_id, client_id, instruction }) => {
        if (agentById(agent_id)!.perClient && !client_id) throw new Error('This agent needs a client_id.');
        return out({ started: true, job_id: await queue(agent_id, agent_id === 'sales' ? null : client_id, instruction) });
      },
    }),
    tool({
      name: 'set_agent', description: 'Switches an agent on or off, or changes how often it runs by itself. Use only when the owner asks for it in this chat.',
      inputSchema: z.object({ agent_id: specialist, enabled: z.boolean().optional(), schedule: z.enum(['off', 'daily', 'weekly']).optional() }).refine((v) => v.enabled !== undefined || v.schedule, 'Say what to change.'),
      run: async ({ agent_id, ...patch }) => out(must(await db.from('agent_settings').update(patch).eq('agent_id', agent_id).select('agent_id, enabled, schedule').single())),
    }),
  ];
}

