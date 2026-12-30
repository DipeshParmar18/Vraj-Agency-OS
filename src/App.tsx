import { Bot, CalendarDays, CheckCheck, ChevronDown, ClipboardCheck, FileSignature, FileText, Flag, Handshake, IndianRupee, LayoutDashboard, LogOut, Menu, MessageCircle, Moon, Plug, Receipt, RefreshCw, Route as Path, ScrollText, Settings as Cog, SquareCheck, Sun, Target, Users } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, Link } from 'react-router';
import { useAi, useApp, useEmail } from './lib/auth.js';
import { setCurrency } from './lib/format.js';
import { useClients } from './lib/hooks.js';
import { isFlag } from './lib/insights.js';
import { isDemo, signOut, useTable, refresh } from './lib/store.js';
import { TeamProvider, useTeam } from './lib/team.js';
import type { Job, Settings as SettingsRow, WorkItem } from './lib/types.js';
import { Approvals } from './pages/Approvals.js';
import { ClientDetail } from './pages/ClientDetail.js';
import { Clients } from './pages/Clients.js';
import { Flags } from './pages/Flags.js';
import { Home } from './pages/Home.js';
import { Integrations } from './pages/Integrations.js';
import { Jarvis } from './pages/Jarvis.js';
import { Kpis } from './pages/Kpis.js';
import { Allow } from './pages/Allow.js';
import { Agreement, Agreements } from './pages/Agreements.js';
import { Invoice, Invoices } from './pages/Invoices.js';
import { LeadToPayment } from './pages/LeadToPayment.js';
import { Meetings } from './pages/Meetings.js';
import { Onboarding } from './pages/Onboarding.js';
import { Payments } from './pages/Payments.js';
import { Print } from './pages/Print.js';
import { Proposal, Proposals } from './pages/Proposals.js';
import { Renewals } from './pages/Renewals.js';
import { Report, Reports } from './pages/Reports.js';
import { AllLeads, FindLeads, FollowUps, Messages, Qualified, Sales } from './pages/Sales.js';
import { SalesLead } from './pages/SalesLead.js';
import { Settings } from './pages/Settings.js';
import { TaskDetail } from './pages/TaskDetail.js';
import { Tasks } from './pages/Tasks.js';
import { Team } from './pages/Team.js';
import { attempt, Empty, Loading, Notice, Toaster } from './ui/bits.js';

const GROUPS = [
  ['Agency', [['/', 'Dashboard', LayoutDashboard], ['/lead-to-payment', 'Lead to payment', Path], ['/clients', 'Clients', Users], ['/sales', 'Sales', Handshake], ['/tasks', 'Tasks', SquareCheck], ['/flags', 'Flags', Flag]]],
  ['Close deals', [['/meetings', 'Meetings', CalendarDays], ['/proposals', 'Proposals', FileText], ['/agreements', 'Agreements', FileSignature]]],
  ['Run projects', [['/onboarding', 'Onboarding', ClipboardCheck], ['/reports', 'Monthly reports', ScrollText], ['/renewals', 'Renew or close', RefreshCw]]],
  ['Money', [['/invoices', 'Invoices', Receipt], ['/payments', 'Payments', IndianRupee]]],
  ['AI team', [['/jarvis', 'Jarvis', MessageCircle], ['/team', 'Agents', Bot], ['/kpis', 'Agent KPIs', Target], ['/approvals', 'Approvals', CheckCheck]]],
  ['Setup', [['/integrations', 'Integrations', Plug], ['/settings', 'Settings', Cog]]],
] as const;

const SALES = [
  ['/sales/find', 'Find leads'], ['/sales/leads', 'All leads'], ['/sales/qualified', 'Qualified'],
  ['/sales/messages', 'Messages'], ['/sales/follow-ups', 'Follow-ups'],
] as const;

const SALES_OPEN = 'sales-menu';
const Brand = () => <div className="brand"><img src="/icon.svg" alt="" /><span>Vraj Digital Marketing Ai Agency</span></div>;

export const App = () => (
  <TeamProvider><Routes><Route path="print/:kind/:id" element={<Print />} /><Route path="allow" element={<Allow />} /><Route path="*" element={<Shell />} /></Routes></TeamProvider>
);

function Shell() {
  const { agentName } = useTeam();
  const ai = useAi();
  const app = useApp();
  const email = useEmail();
  const [open, setOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(() => { try { return localStorage.getItem(SALES_OPEN) !== 'closed'; } catch { return true; } });
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'light');
  const { pathname } = useLocation();
  const settings = useTable<SettingsRow>('settings');
  const pending = useTable<WorkItem>('work_items', { eq: { status: 'pending' } });
  const clients = useClients();
  const jobs = useTable<Job>('agent_jobs', { order: 'created_at', limit: 30 });
  if (settings.data?.[0]) setCurrency(settings.data[0].currency);

  const counts: Record<string, [number, string, string]> = {
    '/approvals': [pending.data?.length ?? 0, 'waiting', ''],
    '/flags': [clients.data?.filter((c) => c.status !== 'ended').flatMap((c) => c.insights).filter(isFlag).length ?? 0, 'flags', 'bad'],
  };

  // While an agent is working, check for its results every few seconds.
  const busy = jobs.data?.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => { if (!document.hidden) refresh('agent_jobs', 'work_items', 'leads', 'tasks'); }, 6000);
    return () => { clearInterval(t); refresh('work_items', 'leads', 'tasks'); };
  }, [busy]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);

  const toggleSales = () => {
    try { localStorage.setItem(SALES_OPEN, salesOpen ? 'closed' : 'open'); } catch { /* storage is blocked: the choice lasts until reload */ }
    setSalesOpen(!salesOpen);
  };
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage is blocked: the choice lasts until reload */ }
    setTheme(next);
  };

  return (
    <>
      {isDemo && <div className="demo">Preview with sample data. Changes are not saved.</div>}
      <div className="topbar"><Brand /><button className="btn plain icon" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button></div>
      <div className="shell">
        {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
        <nav className={`side ${open ? 'open' : ''}`} aria-label="Main">
          <Brand />
          <div className="links">
            {GROUPS.map(([group, links]) => (
              <div key={group} className="navgroup" role="group" aria-label={group}>
                <span className="navlabel" aria-hidden>{group}</span>
                {links.map(([to, label, Icon]) => (
                  <Fragment key={to}>
                    <div className="navrow">
                      <NavLink to={to} end={to === '/' || to === '/sales'} className="nav" onClick={() => setOpen(false)}><Icon size={19} aria-hidden />{to === '/jarvis' ? agentName('jarvis') : label}
                        {counts[to]?.[0] > 0 && <span className={`count ${counts[to][2]}`}>{counts[to][0]}<span className="sr"> {counts[to][1]}</span></span>}
                      </NavLink>
                      {to === '/sales' && <button className="btn plain icon" aria-label="Sales menu" aria-expanded={salesOpen} onClick={toggleSales}><ChevronDown size={16} /></button>}
                    </div>
                    {to === '/sales' && salesOpen && <div className="subnav" role="group" aria-label="Sales">{SALES.map(([sub, name]) => <NavLink key={sub} to={sub} className="nav" onClick={() => setOpen(false)}>{name}</NavLink>)}</div>}
                  </Fragment>
                ))}
              </div>
            ))}
          </div>
          <div className="foot">
            {!ai && (app ? <Link to="/tasks" className="off on"><b>AI team is ready</b>Start work or switch the AI.</Link> : <Link to="/integrations" className="off"><b>AI team is off</b>Connect Claude, ChatGPT or Gemini.</Link>)}
            <div className="me">
              <span className="initials" aria-hidden>{(email[0] ?? 'V').toUpperCase()}</span>
              <div><b>Owner</b><span title={email}>{email || 'Signed in'}</span></div>
              <button className="btn plain icon" aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={flip}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
              {!isDemo && <button className="btn plain icon" aria-label="Sign out" title="Sign out" onClick={() => attempt(signOut)}><LogOut size={18} /></button>}
            </div>
          </div>
        </nav>
        <main className="main"><div className="page">
          {settings.error ? <Notice tone="bad">{settings.error}</Notice> : !settings.data ? <Loading /> : (
            <Routes>
              <Route index element={<Home />} />
              <Route path="jarvis" element={<Jarvis />} />
              <Route path="approvals" element={<Approvals />} />
              <Route path="clients" element={<Clients />} />
              <Route path="clients/:id/:tab?" element={<ClientDetail />} />
              <Route path="sales" element={<Sales />} />
              <Route path="sales/find" element={<FindLeads />} />
              <Route path="sales/leads" element={<AllLeads />} />
              <Route path="sales/leads/:id" element={<SalesLead />} />
              <Route path="sales/qualified" element={<Qualified />} />
              <Route path="sales/messages" element={<Messages />} />
              <Route path="sales/follow-ups" element={<FollowUps />} />
              <Route path="leads" element={<Navigate to="/sales" replace />} />
              <Route path="lead-to-payment" element={<LeadToPayment />} />
              <Route path="meetings" element={<Meetings />} />
              <Route path="proposals" element={<Proposals />} />
              <Route path="proposals/:id" element={<Proposal />} />
              <Route path="agreements" element={<Agreements />} />
              <Route path="agreements/:id" element={<Agreement />} />
              <Route path="onboarding" element={<Onboarding />} />
              <Route path="reports" element={<Reports />} />
              <Route path="reports/:id" element={<Report />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="invoices/:id" element={<Invoice />} />
              <Route path="payments" element={<Payments />} />
              <Route path="renewals" element={<Renewals />} />
              <Route path="flags" element={<Flags />} />
              <Route path="kpis" element={<Kpis />} />
              <Route path="tasks" element={<Tasks />} />
              <Route path="tasks/:id" element={<TaskDetail />} />
              <Route path="team" element={<Team />} />
              <Route path="integrations" element={<Integrations />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Empty title="This page does not exist."><Link className="btn" to="/">Go to the dashboard</Link></Empty>} />
            </Routes>
          )}
        </div></main>
      </div>
      <Toaster />
    </>
  );
}
