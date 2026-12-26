import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useClientNames } from '../lib/hooks.js';
import { useTable } from '../lib/store.js';
import type { Task } from '../lib/types.js';
import { Empty, Head, Loading, Notice } from '../ui/bits.js';
import { TaskForm } from '../ui/forms.js';
import { byUrgency, TaskList } from '../ui/TaskList.js';

export function Tasks() {
  const { data, error } = useTable<Task>('tasks', { order: 'created_at' });
  const { clients } = useClientNames();
  const [done, setDone] = useState(false);
  const [client, setClient] = useState('');
  const [adding, setAdding] = useState(false);
  const shown = data?.filter((t) => (t.status === 'done') === done && (!client || (client === 'agency' ? !t.client_id : t.client_id === client))).sort(byUrgency);
  return (
    <>
      <Head title="Tasks" actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add task</button>} />
      <div className="row"><div className="seg"><button aria-pressed={!done} onClick={() => setDone(false)}>Open</button><button aria-pressed={done} onClick={() => setDone(true)}>Done</button></div>
        <select aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}><option value="">All clients</option><option value="agency">Agency</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      {error ? <Notice tone="bad">{error}</Notice> : <div className="panel">{!shown ? <Loading /> : shown.length ? <TaskList tasks={shown} showClient /> : <Empty title={done ? 'Nothing is done yet.' : 'No open tasks.'} />}</div>}
      {adding && <TaskForm onClose={() => setAdding(false)} />}
    </>
  );
}
