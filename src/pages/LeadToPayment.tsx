import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { monthName, monthStart, type Agreement, type ChecklistItem, type Meeting, type Proposal, type Report } from '../../shared/deals.js';
import { toBill, useInvoices } from '../lib/deals.js';
import { money, plural, today } from '../lib/format.js';
import { useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Client, Lead, Task, WorkItem } from '../lib/types.js';
import { AgentIcon, Head, Loading, Notice, Panel, Tag, type Tone } from '../ui/bits.js';
import { endingSoon } from './Renewals.js';

/** Every module in the order of the work, with what is waiting in each. */
export function LeadToPayment() {
  const { agentName } = useTeam();
  const leads = useTable<Lead>('leads'), tasks = useTable<Task>('tasks'), clients = useTable<Client>('clients'), drafts = useTable<WorkItem>('work_items', { eq: { status: 'pending' } });
  const meetings = useTable<Meeting>('meetings'), proposals = useTable<Proposal>('proposals'), agreements = useTable<Agreement>('agreements'), steps = useTable<ChecklistItem>('checklist_items'), reports = useTable<Report>('reports');
  const { data: invoices, error: moneyError } = useInvoices();
  const error = [leads, tasks, clients, drafts, meetings, proposals, agreements, steps, reports].find((t) => t.error)?.error || moneyError;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!leads.data || !tasks.data || !clients.data || !drafts.data || !meetings.data || !proposals.data || !agreements.data || !steps.data || !reports.data || !invoices) return <Loading />;

  const now = today(), last = monthStart(now, 1), next = monthStart(now);
  const fresh = leads.data.filter((l) => l.stage === 'new'), followUps = tasks.data.filter((t) => t.agent_id === 'sales' && t.status !== 'done' && t.due_date && t.due_date <= now);
  const active = clients.data.filter((c) => c.status === 'active'), unreported = active.filter((c) => c.created_at.slice(0, 10) < next && !reports.data!.some((r) => r.client_id === c.id && r.month === last && r.status === 'sent'));
  const closing = clients.data.filter((c) => c.status !== 'ended' && steps.data!.some((s) => s.client_id === c.id && s.phase === 'closing'));
  const late = invoices.filter((i) => i.daysLate), open = invoices.filter((i) => i.due > 0), toInvoice = toBill(active, invoices, next).length + invoices.filter((i) => i.status === 'draft').length;
  const count = (n: number, one: string, tone: Tone = 'warn', many?: string): [string, Tone] => (n ? [plural(n, one, many), tone] : ['Nothing waiting', '']);
  type Step = [title: string, text: string, agent: string, to: string, state: [string, Tone]];
  const groups: [string, Step[]][] = [
    ['Win the client', [
      ['Find leads', 'Search the free map and save good businesses.', 'sales', '/sales/find', count(leads.data.filter((l) => !['won', 'lost'].includes(l.stage)).length, 'open lead', 'info')],
      ['Check and qualify', 'Check the website and score each lead.', 'sales', '/sales', count(fresh.filter((l) => l.score == null).length, 'lead to score', 'warn', 'leads to score')],
      ['Contact and follow up', 'Send the first message, then follow up.', 'sales', '/sales/follow-ups', count(followUps.length, 'follow-up due', 'warn', 'follow-ups due')],
      ['Meet', 'Learn the need, the budget and who decides.', 'sales', '/meetings', count(meetings.data.filter((m) => m.status === 'planned').length, 'meeting', 'info')],
      ['Propose', 'Write what you will do and what it costs.', 'sales', '/proposals', count(proposals.data.filter((p) => ['draft', 'sent'].includes(p.status)).length, 'open proposal')],
      ['Agree', 'Get it signed before work starts.', 'jarvis', '/agreements', count(agreements.data.filter((a) => ['draft', 'sent'].includes(a.status)).length, 'to sign', 'warn', 'to sign')],
    ]],
    ['Do the work', [
      ['Onboard', 'Collect access, files and billing details.', 'jarvis', '/onboarding', count(clients.data.filter((c) => c.status === 'onboarding').length, 'client starting', 'info', 'clients starting')],
      ['Plan and do', 'Tasks for each client, given to the right agent.', 'jarvis', '/tasks', count(tasks.data.filter((t) => t.client_id && t.status !== 'done').length, 'open task', 'info')],
      ['Approve', 'Check every draft before it is used.', 'jarvis', '/approvals', count(drafts.data.length, 'draft to check', 'warn', 'drafts to check')],
      ['Report', `Send each client a report for ${monthName(last)}.`, 'analytics', '/reports', count(unreported.length, 'report to send', 'warn', 'reports to send')],
    ]],
    ['Get paid', [
      ['Invoice', 'Issue the invoice and send it.', 'jarvis', '/invoices', count(toInvoice, 'to issue', 'warn', 'to issue')],
      ['Collect', 'Record payments and remind late payers.', 'jarvis', '/payments', late.length ? [`${money(late.reduce((s, i) => s + i.due, 0))} overdue`, 'bad'] : open.length ? [`${money(open.reduce((s, i) => s + i.due, 0))} to come`, 'info'] : ['Nothing waiting', '']],
      ['Renew or close', 'Renew in time, or finish with the final payment.', 'sales', '/renewals', count(endingSoon(agreements.data, now).length + closing.length, 'to decide', 'warn', 'to decide')],
    ]],
  ];
  let n = 0;
  return (
    <>
      <Head title="Lead to payment">Every step from finding a lead to the final payment, and what is waiting in each.</Head>
      {groups.map(([title, list]) => <Panel key={title} title={title}><ol className="steps">{list.map(([name, text, agent, to, [label, tone]]) => (
        <li key={to + name}><Link to={to}><span className="n num">{++n}</span><span title={agentName(agent)}><AgentIcon id={agent} /></span><span><b>{name}</b><span className="muted small">{text}</span></span><Tag tone={tone}>{label}</Tag><ChevronRight size={17} aria-hidden /></Link></li>
      ))}</ol></Panel>)}
    </>
  );
}
