import { clientHealth, type GoalProgress, type Health } from '../../shared/health.js';
import { today } from './format.js';
import { store, useQuery, useTable } from './store.js';
import { clientInsights, type Insight } from './insights.js';
import type { Client, ClientSource, Task, WorkItem } from './types.js';

export type FullClient = Client & { health: Health; openTasks: number; waiting: number; goals: GoalProgress[]; sources: ClientSource[]; insights: Insight[] };

/** Clients with their health, worked out from tasks, goals and data sources, and what needs attention. */
export function useClients() {
  return useQuery(['clients', 'tasks', 'goals', 'client_sources', 'work_items'], async () => {
    const [clients, tasks, goals, sources, drafts] = await Promise.all([
      store.list('clients', { order: 'name', ascending: true }) as Promise<Client[]>,
      store.list('tasks', { order: 'created_at' }) as Promise<Task[]>,
      store.rpc('goal_progress') as Promise<GoalProgress[]>,
      store.list('client_sources', { order: 'source' }) as Promise<ClientSource[]>,
      store.list('work_items', { eq: { status: 'pending' } }) as Promise<WorkItem[]>,
    ]);
    return clients.map((c): FullClient => {
      const mine = tasks.filter((t) => t.client_id === c.id);
      const own = { goals: goals.filter((g) => g.client_id === c.id), sources: sources.filter((s) => s.client_id === c.id) };
      const waiting = drafts.filter((w) => w.client_id === c.id).length;
      return { ...c, ...own, waiting, insights: clientInsights({ ...own, client: c, tasks: mine, waiting, today: today() }), openTasks: mine.filter((t) => t.status !== 'done').length, health: clientHealth({ ...own, tasks: mine, brief: c.brief, today: today() }) };
    });
  });
}

/** Looks up a client name by ID. */
export function useClientNames() {
  const { data } = useTable<Client>('clients', { order: 'name', ascending: true });
  return { clients: data ?? [], nameOf: (id: string | null) => (id ? data?.find((c) => c.id === id)?.name ?? 'Client' : 'Agency') };
}
