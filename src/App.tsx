import { Bot, CheckCheck, Handshake, LayoutDashboard, ListTodo, LogOut, Menu, MessageCircle, Moon, Plug, Settings as Cog, Sun, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, Link } from 'react-router';
import { useAi } from './lib/auth.js';
import { setCurrency } from './lib/format.js';
import { isDemo, signOut, useTable, refresh } from './lib/store.js';
import { TeamProvider, useTeam } from './lib/team.js';
import type { Job, Settings as SettingsRow, WorkItem } from './lib/types.js';
import { Approvals } from './pages/Approvals.js';
import { ClientDetail } from './pages/ClientDetail.js';
import { Clients } from './pages/Clients.js';
import { Home } from './pages/Home.js';
import { Integrations } from './pages/Integrations.js';
import { Jarvis } from './pages/Jarvis.js';
import { Sales } from './pages/Sales.js';
import { SalesLead } from './pages/SalesLead.js';
import { Settings } from './pages/Settings.js';
import { Tasks } from './pages/Tasks.js';
import { Team } from './pages/Team.js';
import { attempt, Empty, Loading, Notice, Toaster } from './ui/bits.js';

const LINKS = [
  ['/', 'Command center', LayoutDashboard], ['/jarvis', 'Jarvis', MessageCircle], ['/approvals', 'Approvals', CheckCheck],
  ['/clients', 'Clients', Users], ['/sales', 'Sales', Handshake], ['/tasks', 'Tasks', ListTodo],
  ['/team', 'AI team', Bot], ['/integrations', 'Integrations', Plug], ['/settings', 'Settings', Cog],
] as const;

const Brand = () => <div className="brand"><img src="/icon.svg" alt="" /><span>Vraj Digital Marketing Ai Agency</span></div>;

export const App = () => <TeamProvider><Shell /></TeamProvider>;

function Shell() {
  const { agentName } = useTeam();
  const ai = useAi();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? 'light');
  const { pathname } = useLocation();
  const settings = useTable<SettingsRow>('settings');
  const pending = useTable<WorkItem>('work_items', { eq: { status: 'pending' } });
  const jobs = useTable<Job>('agent_jobs', { order: 'created_at', limit: 30 });
  if (settings.data?.[0]) setCurrency(settings.data[0].currency);

  // While an agent is working, check for its results every few seconds.
  const busy = jobs.data?.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => { if (!document.hidden) refresh('agent_jobs', 'work_items', 'leads'); }, 6000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);

  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage is blocked: the choice lasts until reload */ }
    setTheme(next);
  };

  return (
    <>
      {isDemo && <div className="demo">Preview with sample data. Changes are not saved.</div>}
      {!ai && <div className="demo">The AI team is off, because no AI is connected. Everything else works.</div>}
      <div className="topbar"><Brand /><button className="btn plain icon" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button></div>
      <div className="shell">
        {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
        <nav className={`side ${open ? 'open' : ''}`} aria-label="Main">
          <Brand />
          {LINKS.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className="nav"><Icon size={18} aria-hidden />{to === '/jarvis' ? agentName('jarvis') : label}
              {to === '/approvals' && Boolean(pending.data?.length) && <span className="count">{pending.data!.length}<span className="sr"> waiting</span></span>}
            </NavLink>
          ))}
          <div className="foot">
            <button className="nav" onClick={flip}>{theme === 'dark' ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
            {!isDemo && <button className="nav" onClick={() => attempt(signOut)}><LogOut size={18} aria-hidden />Sign out</button>}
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
              <Route path="sales/:id" element={<SalesLead />} />
              <Route path="leads" element={<Navigate to="/sales" replace />} />
              <Route path="tasks" element={<Tasks />} />
              <Route path="team" element={<Team />} />
              <Route path="integrations" element={<Integrations />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Empty title="This page does not exist."><Link className="btn" to="/">Go to the command center</Link></Empty>} />
            </Routes>
          )}
        </div></main>
      </div>
      <Toaster />
    </>
  );
}
