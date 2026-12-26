import { createContext, useContext, type ReactNode } from 'react';
import { agentById } from '../../shared/agents.js';
import { useTable } from './store.js';
import type { AgentSetting } from './types.js';

const Team = createContext<AgentSetting[]>([]);

/** Loads the agents' names and pictures once for the whole app. */
export function TeamProvider({ children }: { children: ReactNode }) {
  return <Team value={useTable<AgentSetting>('agent_settings').data ?? []}>{children}</Team>;
}

export function useTeam() {
  const rows = useContext(Team);
  const own = (id: string) => rows.find((r) => r.agent_id === id);
  return { agentName: (id: string) => own(id)?.name || agentById(id)?.name || 'Agent', picture: (id: string) => own(id)?.avatar || '' };
}
