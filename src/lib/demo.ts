import { noteCheck, scoreLead } from '../../shared/sales.js';
import { AGENTS, agentById } from '../../shared/agents.js';
import { compare, daysAgo, type MetricRow } from '../../shared/metrics.js';
import type { WebsiteReport } from '../../shared/website.js';
import { DEAL_DEFAULTS, demoBusiness, demoDeals, demoIssue } from './demo-deals.js';
import type { JarvisEvent, Store } from './store.js';
import type { Client, Goal, Job, Lead, Task, WorkItem } from './types.js';

// Sample data for the preview. Every name and number here is invented.
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const id = () => crypto.randomUUID();
const C = { solar: id(), dental: id(), home: id() };

const clients: Client[] = [
  { id: C.solar, name: 'Sample Solar Co', industry: 'Solar installation', website: 'https://example.com', status: 'active', contract: 'Retainer', monthly_value: 45000, services: ['google_ads', 'seo', 'social', 'analytics'], brief: 'Goal: more home installation enquiries at under ₹900 each.\nTone: clear and practical, no hype.\nLimits: do not promise exact subsidy amounts.', notes: '', created_at: ago(2000) },
  { id: C.dental, name: 'Sample Dental Clinic', industry: 'Healthcare', website: 'https://example.org', status: 'active', contract: 'Retainer', monthly_value: 30000, services: ['google_ads', 'seo', 'web'], brief: 'Goal: more appointment bookings for implants and aligners.\nTone: calm and reassuring.', notes: '', created_at: ago(1500) },
  { id: C.home, name: 'Sample Furniture Store', industry: 'Home and living', website: 'https://example.net', status: 'onboarding', contract: 'Project', monthly_value: 25000, services: ['meta_ads', 'web', 'social'], brief: '', notes: '', created_at: ago(200) },
];
const goals: Goal[] = [
  { id: id(), client_id: C.solar, source: 'google_ads', metric: 'conversions', target: 120 },
  { id: id(), client_id: C.solar, source: 'gsc', metric: 'clicks', target: 2400 },
  { id: id(), client_id: C.dental, source: 'google_ads', metric: 'conversions', target: 95 },
];
const tasks: Task[] = [
  { client_id: C.solar, title: 'Add negative keywords from the approved list', agent_id: 'google_ads', status: 'open', priority: 'high', due_date: daysAgo(0) },
  { client_id: C.dental, title: 'Update the implants page title and meta description', agent_id: 'seo', status: 'review', priority: 'medium', due_date: daysAgo(2) },
  { client_id: C.home, title: 'Write the client brief', agent_id: null, status: 'open', priority: 'high', due_date: daysAgo(-2) },
  { client_id: null, title: 'Follow up on the interior design proposal', agent_id: 'sales', status: 'open', priority: 'medium', due_date: daysAgo(-1) },
  { client_id: C.solar, title: 'Connect Microsoft Clarity', agent_id: 'analytics', status: 'done', priority: 'low', due_date: daysAgo(1), done_at: ago(40) },
  { client_id: C.solar, title: 'Plan the first week of posts', agent_id: 'social', status: 'review', priority: 'medium', due_date: daysAgo(-3) },
  { client_id: C.solar, title: 'Fix titles on the rooftop solar pages', agent_id: 'seo', status: 'approved', priority: 'medium', due_date: daysAgo(-4) },
  { client_id: C.dental, title: 'Review search terms and wasted spend', agent_id: 'google_ads', status: 'review', priority: 'high', due_date: daysAgo(-1) },
  { client_id: C.dental, title: 'Improve the appointment page', agent_id: 'web', status: 'in_progress', priority: 'medium', due_date: daysAgo(-6) },
  { client_id: C.solar, title: 'Check conversion tracking in Google Ads', agent_id: 'google_ads', status: 'done', priority: 'high', due_date: daysAgo(4), done_at: ago(110) },
].map((t, i) => ({ id: id(), details: '', created_by: i % 2 ? 'jarvis' : 'owner', created_at: ago(30 + i * 9), ...t }) as Task);
const leads: Lead[] = [
  { name: 'Sample Lead One', company: 'Interior design studio', interest: 'Website and Meta Ads', stage: 'proposal', value: 60000, phone: '+91 00000 00001', ...scoreLead({ need: 2, pay: 2, reach: 2, fit: 1, timing: 0 }, 'Clear budget and an old website.') },
  { name: 'Sample Lead Two', company: 'Coaching institute', interest: 'Google Ads', stage: 'contacted', value: 35000, email: 'sample@example.com', ...scoreLead({ need: 1, pay: 1, reach: 1, fit: 2, timing: 0 }, 'Good fit, but the timeline is open.') },
  { name: 'Sample Lead Three', company: 'Packaging supplier', interest: 'SEO', stage: 'new', value: 40000, score: null, score_reason: '', website: 'https://example.com/', email: 'hello@example.com' },
  { name: 'Sample Lead Four', company: 'Yoga studio', interest: 'Social media', stage: 'won', value: 18000, phone: '+91 00000 00002', ...scoreLead({ need: 2, pay: 1, reach: 2, fit: 1, timing: 0 }, 'Small scope, quick decision.') },
].map((l, i) => ({ id: id(), email: '', phone: '', website: '', notes: '', created_at: ago(20 + i * 40), ...l }) as Lead);

// A finished lead task, so the preview shows what the agent delivers.
const leadTask = { id: id(), client_id: null, title: 'Find new roofing leads in Sample State', details: '', agent_id: 'sales', status: 'review', priority: 'high', due_date: daysAgo(0), created_by: 'owner', created_at: ago(5) } as Task;
tasks.push(leadTask);
leads.push(...([['Example Roofing One', 'Sample City', 'office@example.com', 2, 2], ['Example Roofing Two', 'Sample Town', '', 2, 1], ['Example Roofing Three', 'Sample City', '', 1, 0]] as const).map(([name, city, email, need, pay], i) => ({
  id: id(), name, company: name, city, email, phone: `+1 000 000 000${i + 1}`, website: 'https://example.com/', source_url: 'https://example.com/', task_id: leadTask.id, interest: 'Website and SEO', stage: 'new', value: 0,
  ...scoreLead({ need, pay, reach: 1, fit: 2, timing: 0 }, 'The website has no enquiry form.'), notes: `Found on the web on ${daysAgo(0)}: https://example.com/\nSeen: no enquiry form`, created_at: ago(4),
}) as Lead));

const work: WorkItem[] = [
  { agent_id: 'google_ads', client_id: C.solar, category: 'Negative keywords', title: 'Block 6 job and DIY searches in the Residential campaign', impact: 5, effort: 1, status: 'pending', created_at: ago(3),
    summary: 'These searches took ₹8,420 in 30 days with no conversions. Blocking them moves that spend to buyers.',
    content: '## Add as negative keywords\n\n| Search term | Match type | Spend, 30 days | Conversions |\n|---|---|---|---|\n| solar panel technician jobs | Phrase | ₹2,310 | 0 |\n| solar course | Phrase | ₹1,890 | 0 |\n| how to make solar panel | Phrase | ₹1,640 | 0 |\n| solar panel images | Exact | ₹980 | 0 |\n| solar project pdf | Phrase | ₹900 | 0 |\n| solar salary | Phrase | ₹700 | 0 |\n\n**Where:** campaign level, Residential Search.\n\n**Check after 14 days:** cost per conversion should fall. If impressions drop by more than 15%, review the phrase matches.' },
  { agent_id: 'seo', client_id: C.dental, category: 'Title and meta', title: 'Rewrite the title and description on the implants page', impact: 4, effort: 1, status: 'pending', created_at: ago(6),
    summary: 'The page sits at position 5.2 with a 1.1% click-through rate. The current title is cut off in search results.',
    content: '**Title**\n\nDental Implants: Cost, Steps and Recovery Time\n\n**Meta description**\n\nSee what dental implants cost, how each visit works and how long healing takes. Book a consultation to get a clear plan before you decide.\n\n**Why this version**\n\n- Leads with the words people search for\n- Answers the three questions that appear most in the queries for this page' },
  { agent_id: 'social', client_id: C.solar, category: 'Social posts', title: 'Five posts for next week: monsoon readiness', impact: 3, effort: 2, status: 'pending', created_at: ago(20),
    summary: 'Built around questions that already bring search traffic. No subsidy amounts are quoted, as the brief asks.',
    content: '### Monday, Instagram\n\nDo panels still work on cloudy days? Yes, at a lower output. Here is what to expect from June to September.\n\n**Picture prompt for Muse**\n\n```\nPhotorealistic picture, 3:4 upright. A flat home rooftop in an Indian city with a neat row of solar panels under a grey monsoon sky, wet floor, soft daylight. Camera at eye level. Empty sky in the top third with the words "Cloudy day. Still working." in large white letters. No people, no logos, no other text.\n```\n\nAdd the AI label when you post it, because it looks like a real photo.\n\n### Wednesday, Facebook\n\nThree checks to make before the rain: mounting bolts, cable entry points and the inverter vent.' },
  { agent_id: 'sales', client_id: null, category: 'Follow-up email', title: 'Follow-up for the interior design studio', impact: 4, effort: 1, status: 'approved', decided_at: ago(20), created_at: ago(28),
    summary: 'The proposal went out four days ago. This note answers the timeline question they raised.', content: 'Hi,\n\nYou asked whether the site can be live before your launch. Yes, if we agree the page list this week.\n\nShall we fix a 20 minute call to settle it?' },
  { agent_id: 'google_ads', client_id: C.solar, category: 'Ad copy', title: 'New headlines for the Residential campaign', impact: 4, effort: 1, status: 'applied', decided_at: ago(90), created_at: ago(120), summary: 'Three headlines built on the searches that convert best.', content: '- Home Solar in 3 Clear Steps\n- See Your Roof Plan First\n- Solar Quote Within 2 Days' },
  { agent_id: 'seo', client_id: C.solar, category: 'Content', title: 'Add a cost section to the rooftop page', impact: 3, effort: 2, status: 'applied', decided_at: ago(140), created_at: ago(160), summary: 'Cost questions bring many impressions and few clicks.', content: 'A short section that explains what changes the price.' },
  { agent_id: 'seo', client_id: C.dental, category: 'Content', title: 'Combine two thin aligner pages', impact: 2, effort: 3, status: 'rejected', decided_at: ago(200), created_at: ago(220), summary: 'Both pages compete for the same search.', content: 'Move the useful parts into one page.' },
].map((w) => ({ id: id(), lead_id: null, feedback: '', decided_at: null, ...w }) as WorkItem);

const jobs: Job[] = [
  { agent_id: 'jarvis', client_id: null, trigger: 'schedule', status: 'done', created_at: ago(2), finished_at: ago(2),
    result: '**Needs you today:** the negative keyword list for Sample Solar Co. It stops about ₹8,400 a month of wasted spend and takes a minute to approve.\n\n- **Sample Solar Co:** Google Ads conversions are up on the month before, and search clicks keep growing.\n- **Sample Dental Clinic:** conversions are behind goal. The implants page title is the quickest fix, and the draft is ready.\n- **Sample Furniture Store:** there is no brief yet, so the team is holding back.\n\nNext, I suggest Vision checks the booking form on the dental site.' },
  { agent_id: 'google_ads', client_id: C.solar, trigger: 'schedule', status: 'done', created_at: ago(3), finished_at: ago(3), result: 'Checked 30 days of campaigns and search terms. Drafted one list of negative keywords.' },
  { agent_id: 'seo', task_id: tasks[1].id, client_id: C.dental, trigger: 'jarvis', status: 'done', created_at: ago(6), finished_at: ago(6), result: 'Reviewed Search Console and the implants page. Drafted a new title and description.', review_score: 8, review_note: 'Specific and ready to use. The new title matches what people search for.',
    steps: ['Reading the task', 'Reading the client brief', 'Reading the figures from Search Console', 'Writing a draft: Rewrite the title and description on the implants page', 'A senior agent checks the work', 'Score: 8 of 10'].map((text) => ({ at: ago(6), text })) },
].map((j) => ({ id: id(), instruction: '', error: '', ...j }) as Job);

jobs.push({ id: id(), agent_id: 'sales', task_id: leadTask.id, client_id: null, instruction: leadTask.title, trigger: 'owner', status: 'done', error: '', created_at: ago(5), finished_at: ago(4), result: 'Read the websites of 9 roofers and saved the 3 that fit. **Example Roofing One** is ready for a first message. The other two are worth keeping in touch with.' } as Job);

const metrics: MetricRow[] = [];
const wave = (day: number, base: number, growth: number, seed: number) => {
  const weekday = new Date(Date.now() - day * 86_400_000).getUTCDay();
  return Math.max(0, base * (1 + growth * (60 - day) / 60) * (weekday === 0 ? 0.65 : 1) * (1 + 0.16 * Math.sin(day * 1.7 + seed)));
};
for (let d = 62; d >= 1; d--) {
  const put = (client_id: string, source: string, metric: string, value: number) => metrics.push({ client_id, source, metric, date: daysAgo(d), value: Math.round(value * 100) / 100 });
  put(C.solar, 'google_ads', 'conversions', Math.round(wave(d, 3.6, 0.35, 1))); put(C.solar, 'google_ads', 'cost', wave(d, 3100, 0.08, 1)); put(C.solar, 'google_ads', 'clicks', Math.round(wave(d, 96, 0.12, 2))); put(C.solar, 'google_ads', 'conversion_value', wave(d, 21000, 0.3, 1));
  put(C.solar, 'gsc', 'clicks', Math.round(wave(d, 74, 0.3, 3))); put(C.solar, 'gsc', 'impressions', Math.round(wave(d, 2900, 0.25, 3))); put(C.solar, 'gsc', 'position', 14 - (60 - d) / 25);
  put(C.solar, 'ga4', 'sessions', Math.round(wave(d, 210, 0.2, 4))); put(C.solar, 'ga4', 'key_events', Math.round(wave(d, 7, 0.3, 4))); put(C.solar, 'ga4', 'users', Math.round(wave(d, 180, 0.2, 4))); put(C.solar, 'ga4', 'engagement_rate', 0.56 + 0.03 * Math.sin(d));
  put(C.dental, 'google_ads', 'conversions', Math.round(wave(d, 2.7, -0.2, 5))); put(C.dental, 'google_ads', 'cost', wave(d, 2200, 0.1, 5)); put(C.dental, 'google_ads', 'clicks', Math.round(wave(d, 61, -0.05, 5))); put(C.dental, 'google_ads', 'conversion_value', wave(d, 9800, -0.1, 5));
  put(C.dental, 'gsc', 'clicks', Math.round(wave(d, 39, 0.05, 6))); put(C.dental, 'gsc', 'impressions', Math.round(wave(d, 1700, 0.1, 6))); put(C.dental, 'gsc', 'position', 11 + Math.sin(d / 6));
}

const google = id();
const tables: Record<string, Record<string, any>[]> = {
  clients, goals, tasks, leads, work_items: work, agent_jobs: jobs, metric_daily: metrics as never,
  settings: [{ id: true, currency: 'INR', timezone: 'Asia/Kolkata', daily_ai_requests: 450, daily_claude_requests: 0, schedules_enabled: true, house_rules: '', ...demoBusiness }],
  ...demoDeals({ solar: clients[0], dental: clients[1], home: clients[2] }, leads),
  agent_settings: AGENTS.map((a) => ({ agent_id: a.id, enabled: true, instructions: '', name: '', avatar: '', ai: 'gemini', schedule: a.id === 'jarvis' || a.id === 'sales' ? 'daily' : a.id === 'meta_ads' || a.id === 'web' ? 'off' : 'weekly' })),
  agent_skills: [{ id: id(), agent_id: 'google_ads', title: 'Sample: negative keyword checklist', content: '1. Look at the last 30 days of search terms.\n2. List every term with spend and no conversions.\n3. Suggest phrase match unless one exact search is the problem.\n4. Never block a term that contains the client\'s brand name.', enabled: true, created_at: ago(50) }],
  conversations: [], messages: [], audit_log: [], source_snapshots: [],
  connections: [{ id: google, provider: 'google', label: 'sample@example.com', status: 'connected', created_at: ago(900) }],
  client_sources: ([['google_ads', C.solar], ['gsc', C.solar], ['ga4', C.solar], ['google_ads', C.dental], ['gsc', C.dental]] as const)
    .map(([source, client_id]) => ({ id: id(), client_id, connection_id: google, source, external_name: 'Sample account', last_synced_at: ago(2), last_error: '' })),
};

const matches = (row: Record<string, unknown>, eq: Record<string, unknown> = {}) => Object.entries(eq).every(([k, v]) => row[k] === v);
export const demoStore: Store = {
  async list(table, q = {}) {
    let rows = tables[table].filter((r) => matches(r, q.eq) && (!q.gte || String(r[q.gte[0]]) >= q.gte[1]));
    if (q.order) { const k = q.order, s = q.ascending ? 1 : -1; rows = [...rows].sort((a, b) => (a[k] < b[k] ? -s : a[k] > b[k] ? s : 0)); }
    return structuredClone(q.limit ? rows.slice(0, q.limit) : rows);
  },
  async insert(table, row) {
    const defaults = table === 'leads' ? { score: null, score_reason: '', stage: 'new' } : table === 'tasks' ? { status: 'open', created_by: 'owner' } : DEAL_DEFAULTS[table] ?? {};
    const full = { id: id(), created_at: new Date().toISOString(), ...defaults, ...row };
    tables[table].push(full);
    return structuredClone(full);
  },
  async update(table, match, patch) {
    const done = 'status' in patch && table === 'tasks' ? { done_at: patch.status === 'done' ? new Date().toISOString() : null } : {};
    for (const r of tables[table]) if (matches(r, match)) Object.assign(r, table === 'invoices' ? demoIssue(r, patch, tables) : patch, done);
  },
  async remove(table, rowId) {
    tables[table] = tables[table].filter((r) => r.id !== rowId);
    if (table === 'clients') for (const t of Object.keys(tables)) tables[t] = tables[t].filter((r) => r.client_id !== rowId);
  },
  async rpc(name) {
    if (name === 'ai_requests_today') return 38;
    return tables.goals.map((g) => ({ ...g, current: compare(metrics.filter((m) => m.client_id === g.client_id), g.source, 30)?.metrics.find((m) => m.key === g.metric)?.current ?? null }));
  },
};

const demoWebsite = (website: string): WebsiteReport => ({
  website, site: new URL(website).origin, sitemap: { url: `${new URL(website).origin}/sitemap.xml`, pages: 21 },
  problems: [
    { id: 'broken', where: ['/old-offer'] }, { id: 'contact', where: [] }, { id: 'same_title', where: ['/services', '/pricing'] },
    { id: 'no_description', where: ['/about', '/pricing', '/contact'] }, { id: 'thin', where: ['/contact'] }, { id: 'alt', where: ['/', '/gallery'] }, { id: 'tracking', where: [] },
  ],
  pages: ([['/', 200, 'Sample business: home', 'A short sample description.', 640], ['/services', 200, 'Our services', 'What we do.', 420], ['/pricing', 200, 'Our services', '', 260], ['/about', 200, 'About us', '', 310], ['/gallery', 200, 'Gallery', 'Recent work.', 180], ['/contact', 200, 'Contact', '', 60], ['/old-offer', 404, '', '', 0]] as const)
    .map(([path, status, title, description, words]) => ({ path, status, title, description, words, seconds: 0.6 })),
  not_checked: ['14 more pages. One check reads up to 15.', 'Google speed scores, backlinks, the Google Business Profile, and how pages look.'],
});

const PREVIEW = 'This is the preview with sample data, so nothing was sent. It works after you finish the setup steps.';
export async function demoApi(path: string, body: any): Promise<unknown> {
  if (path === 'sources' && body.action === 'status') return { GOOGLE_CLIENT_ID: false, GOOGLE_CLIENT_SECRET: false };
  if (path === 'site-check' && body.client_id) {
    const { website } = clients.find((c) => c.id === body.client_id)!;
    tables.source_snapshots = tables.source_snapshots.filter((s) => s.client_id !== body.client_id);
    tables.source_snapshots.push({ client_id: body.client_id, source: 'website', captured_at: new Date().toISOString(), payload: demoWebsite(website) });
    return { ok: true };
  }
  if (path === 'site-check') {
    const lead = tables.leads.find((l) => l.id === body.lead_id)!;
    lead.notes = noteCheck(lead.notes, ['mobile', 'description', 'tracking'], body.today);
    return { ok: true };
  }
  if (path === 'places') return { area: 'Sample City', more: false, places: [
    { id: 'node/1', name: 'Sample Smile Dental', phone: '+91 00000 00001', email: '', website: '', address: '12 Sample Road', map: 'https://www.openstreetmap.org/' },
    { id: 'node/2', name: 'Example Family Clinic', phone: '', email: 'hello@example.com', website: 'https://example.com/', address: '4 Example Street', map: 'https://www.openstreetmap.org/' },
  ] };
  throw new Error(PREVIEW);
}

export async function demoJarvis(conversationId: string | null, message: string, onEvent: (e: JarvisEvent) => void) {
  let cid = conversationId;
  if (!cid) { cid = id(); tables.conversations.push({ id: cid, title: message.slice(0, 60), created_at: new Date().toISOString() }); }
  onEvent({ type: 'start', conversation_id: cid });
  const say = (role: string, content: string) => tables.messages.push({ id: id(), conversation_id: cid, role, content, created_at: new Date().toISOString() });
  say('user', message);
  const pending = tables.work_items.filter((w) => w.status === 'pending');
  const lines = pending.map((w) => `- **${w.title}**, from ${tables.agent_settings.find((a) => a.agent_id === w.agent_id)?.name || agentById(w.agent_id)?.name}`).join('\n');
  const reply = `I am in preview mode, so this is a fixed reply built from the sample data. I am not connected to AI yet.\n\n${pending.length ? `Drafts waiting for your decision:\n\n${lines}` : 'No drafts are waiting for you.'}\n\nOnce setup is done, I can answer questions about your real clients and start the right agent when you ask.`;
  onEvent({ type: 'tool', name: 'get_agency_overview' });
  await new Promise((r) => setTimeout(r, 500));
  for (const w of reply.split(/(?<= )/)) { onEvent({ type: 'text', text: w }); await new Promise((r) => setTimeout(r, 12)); }
  say('assistant', reply);
  onEvent({ type: 'done' });
}
