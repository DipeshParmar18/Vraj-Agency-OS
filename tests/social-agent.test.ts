import { expect, it, vi } from 'vitest';
import { AGENTS, agentById } from '../shared/agents.js';
import { starterTasks } from '../shared/tasks.js';
import { scopeFor } from '../shared/deals.js';
import { adminDb } from '../server/http.js';
import { systemPrompt } from '../server/prompts.js';
import { as, createDb, SECRET_KEY, supabaseFetch } from './fake-supabase.js';

it('gives every agent a settings row, which its schedule and skills need', async () => {
  const pg = await createDb();
  const rows = await as(pg, { role: 'service_role' }, 'select agent_id, schedule from agent_settings') as { agent_id: string; schedule: string }[];
  expect(rows.map((r) => r.agent_id).sort()).toEqual(AGENTS.map((a) => a.id).sort());
  expect(rows.find((r) => r.agent_id === 'social')?.schedule).toBe('off');

  Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SECRET_KEY: SECRET_KEY });
  vi.stubGlobal('fetch', (input: any, init?: any) => supabaseFetch(pg, new Request(input, init)));
  const jarvis = await systemPrompt(adminDb(), agentById('jarvis')!, 'chat');
  expect(jarvis).toContain('Social Media (agent_id social)');
});

it('covers the social media service from the proposal to the first tasks', () => {
  expect(scopeFor(['social'])).toContain('Social media');
  expect(starterTasks('c', ['social'], () => '2026-12-30').filter((t) => t.agent_id === 'social')).toHaveLength(3);
});
