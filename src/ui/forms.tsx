import { useState } from 'react';
import { AGENTS, SERVICES, SPECIALISTS } from '../../shared/agents.js';
import { useStarts } from '../lib/auth.js';
import { useClientNames } from '../lib/hooks.js';
import { api, refresh, store } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Client, Goal, Lead, Task } from '../lib/types.js';
import { starterTasks, TASK_STAGES } from '../../shared/tasks.js';
import { sourceById, SOURCES, type SourceId } from '../../shared/metrics.js';
import { Field, Form, Modal, toast } from './bits.js';
import { startedText } from './RunTask.js';

const site = (s: string) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s);
const amount = (s: string) => Math.max(0, Number(s) || 0);

/** Starts a task that was just given to an agent. The task is saved already, so a problem is only told. */
export async function startAssigned(id: string, name: string) {
  try { const { queued } = await api<{ queued?: boolean }>('agents', { task_id: id }); toast(startedText(name, queued)); }
  catch (e) { toast(`Task saved, but ${name} could not start. ${e instanceof Error ? e.message : ''}`); }
  refresh('tasks', 'agent_jobs');
}

/** Fills a new project with its first tasks, each given to the right agent. */
export async function addStarterTasks(c: Client) {
  for (const t of starterTasks(c.id, c.services, (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA'))) await store.insert('tasks', t);
}

export function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (c: Client) => void }) {
  return (
    <Modal title={client ? 'Edit client' : 'Add client'} onClose={onClose}>
      <Form submit={client ? 'Save changes' : 'Add client'} onSubmit={async (d, f) => {
        const row = { name: d.name, industry: d.industry, website: site(d.website), status: d.status, contract: d.contract, monthly_value: amount(d.monthly_value), services: f.getAll('services') as string[] };
        if (client) await store.update('clients', { id: client.id }, row);
        else {
          const added = await store.insert('clients', { ...row, brief: '', notes: '' }) as Client;
          if (d.starter === 'on') await addStarterTasks(added);
          onSaved?.(added);
        }
        refresh('clients', 'tasks'); toast(client ? 'Client saved' : 'Client added'); onClose();
      }}>
        <Field label="Name"><input name="name" required maxLength={200} defaultValue={client?.name} /></Field>
        <div className="two">
          <Field label="Industry"><input name="industry" defaultValue={client?.industry} /></Field>
          <Field label="Website" hint="Agents can only read pages on this site."><input name="website" inputMode="url" placeholder="https://" defaultValue={client?.website} /></Field>
          <Field label="Status"><select name="status" defaultValue={client?.status ?? 'onboarding'}><option value="onboarding">Onboarding</option><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select></Field>
          <Field label="Contract"><select name="contract" defaultValue={client?.contract ?? 'Retainer'}><option>Retainer</option><option>Project</option></select></Field>
          <Field label="Monthly value"><input name="monthly_value" type="number" min={0} step="any" defaultValue={client?.monthly_value ?? ''} /></Field>
        </div>
        <fieldset className="checks"><legend>Services</legend>
          {SERVICES.map((s) => <label className="check" key={s.id}><input type="checkbox" name="services" value={s.id} defaultChecked={client?.services.includes(s.id)} />{s.service}</label>)}
        </fieldset>
        {!client && <label className="check"><input type="checkbox" name="starter" defaultChecked />Add starter tasks for these services</label>}
      </Form>
    </Modal>
  );
}

export function TaskForm({ task, clientId, agentId, onClose }: { task?: Task; clientId?: string; agentId?: string; onClose: () => void }) {
  const { clients } = useClientNames();
  const { agentName } = useTeam();
  const starts = useStarts();
  return (
    <Modal title={task ? 'Edit task' : 'Add task'} onClose={onClose}>
      <Form submit={task ? 'Save changes' : 'Add task'} onSubmit={async (d) => {
        const row = { title: d.title, details: d.details, client_id: d.client_id || null, agent_id: d.agent_id || null, status: d.status, priority: d.priority, due_date: d.due_date || null };
        const id = task ? task.id : (await store.insert('tasks', row) as Task).id;
        if (task) await store.update('tasks', { id }, row);
        refresh('tasks'); onClose();
        if (starts && row.agent_id && row.status === 'open' && row.agent_id !== task?.agent_id) await startAssigned(id, agentName(row.agent_id));
        else toast(task ? 'Task saved' : 'Task added');
      }} extra={task && <button type="button" className="btn plain danger" onClick={async () => { await store.remove('tasks', task.id); refresh('tasks'); toast('Task deleted'); onClose(); }}>Delete</button>}>
        <Field label="Task"><input name="title" required maxLength={300} defaultValue={task?.title} /></Field>
        <Field label="Details"><textarea name="details" defaultValue={task?.details} /></Field>
        <div className="two">
          <Field label="Client"><select name="client_id" key={clients.length} defaultValue={task?.client_id ?? clientId ?? ''}><option value="">Agency</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Assigned to" hint={starts ? 'The agent starts by itself after you save.' : undefined}><select name="agent_id" defaultValue={task?.agent_id ?? agentId ?? ''}><option value="">You</option>{SPECIALISTS.map((a) => <option key={a.id} value={a.id}>{agentName(a.id)}, {a.service}</option>)}</select></Field>
          <Field label="Priority"><select name="priority" defaultValue={task?.priority ?? 'medium'}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
          <Field label="Stage"><select name="status" defaultValue={task?.status ?? 'open'}>{TASK_STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Due date"><input name="due_date" type="date" defaultValue={task?.due_date ?? ''} /></Field>
        </div>
      </Form>
    </Modal>
  );
}

export const STAGES = [['new', 'New'], ['contacted', 'Contacted'], ['proposal', 'Proposal'], ['won', 'Won'], ['lost', 'Lost']] as const;
export function LeadForm({ lead, onClose, onDeleted }: { lead?: Lead; onClose: () => void; onDeleted?: () => void }) {
  return (
    <Modal title={lead ? 'Edit lead' : 'Add lead'} onClose={onClose}>
      <Form submit={lead ? 'Save changes' : 'Add lead'} onSubmit={async (d) => {
        const row = { ...d, website: site(d.website), value: amount(d.value) };
        if (lead) await store.update('leads', { id: lead.id }, row); else await store.insert('leads', row);
        refresh('leads'); toast(lead ? 'Lead saved' : 'Lead added'); onClose();
      }} extra={lead && <button type="button" className="btn plain danger" onClick={async () => { await store.remove('leads', lead.id); refresh('leads'); toast('Lead deleted'); onClose(); onDeleted?.(); }}>Delete</button>}>
        <div className="two">
          <Field label="Name"><input name="name" required maxLength={200} defaultValue={lead?.name} /></Field>
          <Field label="Company"><input name="company" defaultValue={lead?.company} /></Field>
          <Field label="Email"><input name="email" type="email" defaultValue={lead?.email} /></Field>
          <Field label="Phone"><input name="phone" type="tel" defaultValue={lead?.phone} /></Field>
          <Field label="Website"><input name="website" inputMode="url" defaultValue={lead?.website} /></Field>
          <Field label="City"><input name="city" maxLength={100} defaultValue={lead?.city} /></Field>
          <Field label="Interested in"><input name="interest" defaultValue={lead?.interest} /></Field>
          <Field label="Stage"><select name="stage" defaultValue={lead?.stage ?? 'new'}>{STAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Value"><input name="value" type="number" min={0} step="any" defaultValue={lead?.value ?? ''} /></Field>
        </div>
        <Field label="Notes" hint="The Sales agent reads these before it scores the lead or writes a follow-up."><textarea name="notes" defaultValue={lead?.notes} /></Field>
      </Form>
    </Modal>
  );
}

export function RunAgentForm({ agentId, clientId, onClose }: { agentId?: string; clientId?: string; onClose: () => void }) {
  const { clients } = useClientNames();
  const { agentName } = useTeam();
  const [picked, setPicked] = useState(agentId ?? 'seo');
  const agent = AGENTS.find((a) => a.id === picked)!;
  return (
    <Modal title="Give an agent work" onClose={onClose}>
      <Form submit="Start" onSubmit={async (d) => {
        await api('agents', { agent_id: picked, client_id: agent.perClient ? d.client_id : null, instruction: d.instruction });
        refresh('agent_jobs'); toast(`${agentName(agent.id)} has started. Its work will appear in Approvals.`); onClose();
      }}>
        <Field label="Agent"><select value={picked} onChange={(e) => setPicked(e.target.value)}>{AGENTS.slice(clientId ? 1 : 0).filter((a) => !clientId || a.perClient).map((a) => <option key={a.id} value={a.id}>{agentName(a.id)}, {a.service}</option>)}</select></Field>
        {agent.perClient && <Field label="Client"><select name="client_id" required key={clients.length} defaultValue={clientId ?? ''}><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <Field label="What should it do?" hint={`Leave empty for the usual job: ${agent.defaultTask}`}><textarea name="instruction" maxLength={4000} /></Field>
      </Form>
    </Modal>
  );
}

/** Adds a goal for one client. Goals are also the KPIs of the agent that works on that data. */
export function GoalForm({ clientId, goals, only, onSaved }: { clientId?: string; goals?: Goal[]; only?: SourceId[]; onSaved?: () => void }) {
  const { clients } = useClientNames();
  const sources = SOURCES.filter((s) => !only?.length || only.includes(s.id));
  return (
    <Form submit="Add goal" onSubmit={async (d) => {
      const [source, m] = d.metric.split(':'), client_id = clientId ?? d.client_id;
      const all = goals ?? await store.list('goals', { eq: { client_id } }) as Goal[];
      if (all.some((g) => g.client_id === client_id && g.source === source && g.metric === m)) throw new Error('There is already a goal for that. Remove it first.');
      const percent = sourceById(source)!.metrics.find((x) => x.key === m)!.format === 'percent';
      await store.insert('goals', { client_id, source, metric: m, target: Number(d.target) / (percent ? 100 : 1) });
      refresh('goals'); toast('Goal added'); onSaved?.();
    }}>
      {!clientId && <Field label="Client"><select name="client_id" required key={clients.length} defaultValue=""><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <div className="two">
        <Field label="Measure"><select name="metric">{sources.map((s) => <optgroup key={s.id} label={s.name}>{s.metrics.map((m) => <option key={m.key} value={`${s.id}:${m.key}`}>{m.label}{m.format === 'percent' ? ' (%)' : ''}</option>)}</optgroup>)}</select></Field>
        <Field label="Target for 30 days"><input name="target" type="number" min="0.01" step="any" required /></Field>
      </div>
    </Form>
  );
}
