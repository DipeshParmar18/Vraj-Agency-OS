import { clientHealth, type GoalProgress, type Health } from '../../shared/health.js';
import { today } from './format.js';
import { store, useQuery, useTable } from './store.js';
import type { Client, ClientSource, Task } from './types.js';

/** Clients with their health, worked out from tasks, goals and data sources. */
export function useClients() {
  return useQuery(['clients', 'tasks', 'goals', 'client_sources'], async () => {
    const [clients, tasks, goals, sources] = await Promise.all([
      store.list('clients', { order: 'name', ascending: true }) as Promise<Client[]>,
      store.list('tasks', { order: 'created_at' }) as Promise<Task[]>,
      store.rpc('goal_progress') as Promise<GoalProgress[]>,
      store.list('client_sources', { order: 'source' }) as Promise<ClientSource[]>,
    ]);
    return clients.map((c): Client & { health: Health; openTasks: number; goals: GoalProgress[]; sources: ClientSource[] } => {
      const mine = tasks.filter((t) => t.client_id === c.id);
      const own = { goals: goals.filter((g) => g.client_id === c.id), sources: sources.filter((s) => s.client_id === c.id) };
      return { ...c, ...own, openTasks: mine.filter((t) => t.status !== 'done').length, health: clientHealth({ ...own, tasks: mine, brief: c.brief, today: today() }) };
    });
  });
}

/** Looks up a client name by ID. */
export function useClientNames() {
  const { data } = useTable<Client>('clients', { order: 'name', ascending: true });
  return { clients: data ?? [], nameOf: (id: string | null) => (id ? data?.find((c) => c.id === id)?.name ?? 'Client' : 'Agency') };
}
