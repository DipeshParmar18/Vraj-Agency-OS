import { useState } from 'react';
import { AGENTS, SERVICES } from '../../shared/agents.js';
import { useClientNames } from '../lib/hooks.js';
import { api, refresh, store } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { Client, Lead, Task } from '../lib/types.js';
import { Field, Form, Modal, toast } from './bits.js';

const site = (s: string) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s);
const amount = (s: string) => Math.max(0, Number(s) || 0);

export function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (c: Client) => void }) {
  return (
    <Modal title={client ? 'Edit client' : 'Add client'} onClose={onClose}>
      <Form submit={client ? 'Save changes' : 'Add client'} onSubmit={async (d, f) => {
        const row = { name: d.name, industry: d.industry, website: site(d.website), status: d.status, contract: d.contract, monthly_value: amount(d.monthly_value), services: f.getAll('services') as string[] };
        if (client) await store.update('clients', { id: client.id }, row);
        else onSaved?.(await store.insert('clients', { ...row, brief: '', notes: '' }) as Client);
        refresh('clients'); toast(client ? 'Client saved' : 'Client added'); onClose();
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
      </Form>
    </Modal>
  );
}

export function TaskForm({ task, clientId, onClose }: { task?: Task; clientId?: string; onClose: () => void }) {
  const { clients } = useClientNames();
  return (
    <Modal title={task ? 'Edit task' : 'Add task'} onClose={onClose}>
      <Form submit={task ? 'Save changes' : 'Add task'} onSubmit={async (d) => {
        const row = { title: d.title, details: d.details, client_id: d.client_id || null, agent_id: d.agent_id || null, priority: d.priority, due_date: d.due_date || null };
        if (task) await store.update('tasks', { id: task.id }, row); else await store.insert('tasks', row);
        refresh('tasks'); toast(task ? 'Task saved' : 'Task added'); onClose();
      }} extra={task && <button type="button" className="btn plain danger" onClick={async () => { await store.remove('tasks', task.id); refresh('tasks'); toast('Task deleted'); onClose(); }}>Delete</button>}>
        <Field label="Task"><input name="title" required maxLength={300} defaultValue={task?.title} /></Field>
        <Field label="Details"><textarea name="details" defaultValue={task?.details} /></Field>
        <div className="two">
          <Field label="Client"><select name="client_id" key={clients.length} defaultValue={task?.client_id ?? clientId ?? ''}><option value="">Agency</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Area"><select name="agent_id" defaultValue={task?.agent_id ?? ''}><option value="">None</option>{AGENTS.slice(1).map((a) => <option key={a.id} value={a.id}>{a.service}</option>)}</select></Field>
          <Field label="Priority"><select name="priority" defaultValue={task?.priority ?? 'medium'}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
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
