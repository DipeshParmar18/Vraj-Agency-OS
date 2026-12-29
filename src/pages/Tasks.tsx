import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { SPECIALISTS } from '../../shared/agents.js';
import { START_WORDS } from '../../shared/apps.js';
import { useAi, useApp } from '../lib/auth.js';
import { useClientNames } from '../lib/hooks.js';
import { useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Task } from '../lib/types.js';
import { Empty, Head, Loading, Notice } from '../ui/bits.js';
import { TaskForm } from '../ui/forms.js';
import { TaskBoard } from '../ui/TaskBoard.js';
import { byUrgency, TaskList } from '../ui/TaskList.js';

export function Tasks() {
  const { data, error } = useTable<Task>('tasks', { order: 'created_at' });
  const { clients } = useClientNames();
  const [view, setView] = useState<'board' | 'list'>('board');
  const [client, setClient] = useState('');
  const [agent, setAgent] = useState('');
  const { agentName } = useTeam();
  const ai = useAi(), app = useApp();
  const [adding, setAdding] = useState(false);
  const shown = data?.filter((t) => (!client || (client === 'agency' ? !t.client_id : t.client_id === client)) && (!agent || (agent === 'me' ? !t.agent_id : t.agent_id === agent)));
  const list = shown && [...shown.filter((t) => t.status !== 'done').sort(byUrgency), ...shown.filter((t) => t.status === 'done')];
  return (
    <>
      <Head title="Tasks" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add task</button>}>Drag a card to the next stage, or press its arrow.</Head>
      {!ai && <Notice>{app ? <>To start the agents on these tasks, open Claude and type <b>{START_WORDS}</b>.</> : <>Agents do not start on tasks yet. <Link to="/integrations">Connect your Claude app</Link> first.</>}</Notice>}
      <div className="row"><div className="seg"><button aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button><button aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button></div>
        <select aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}><option value="">All clients</option><option value="agency">Agency</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Assigned to" value={agent} onChange={(e) => setAgent(e.target.value)}><option value="">Everyone</option><option value="me">You</option>{SPECIALISTS.map((a) => <option key={a.id} value={a.id}>{agentName(a.id)}</option>)}</select></div>
      {error ? <Notice tone="bad">{error}</Notice> : !list ? <Loading /> : view === 'board' ? <TaskBoard tasks={list} showClient clientId={client && client !== 'agency' ? client : undefined} /> : <div className="panel">{list.length ? <TaskList tasks={list} showClient /> : <Empty title="No tasks here." />}</div>}
      {adding && <TaskForm onClose={() => setAdding(false)} />}
    </>
  );
}
