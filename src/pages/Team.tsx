import { BookOpen, ClipboardPlus, Play, Settings2, Trash2, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { AGENTS, SPECIALISTS, TEAMS, type Agent } from '../../shared/agents.js';
import { sourceById } from '../../shared/metrics.js';
import { useAi, useApp, useStarts } from '../lib/auth.js';
import { plural, when } from '../lib/format.js';
import { useClientNames } from '../lib/hooks.js';
import { MAX_SKILL, readPicture, readSkills } from '../lib/skills.js';
import { refresh, store, useQuery, useTable } from '../lib/store.js';
import { useTeam } from '../lib/team.js';
import type { AgentSetting, Job, Settings, Skill } from '../lib/types.js';
import { AgentIcon, attempt, Empty, Field, Form, Head, Loading, Modal, Notice, Panel, Tag, toast, sure } from '../ui/bits.js';
import { RunAgentForm, TaskForm } from '../ui/forms.js';
import { RunDetails } from '../ui/RunDetails.js';
import { JobTag } from './Home.js';
import { useScorecards } from './Kpis.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Team() {
  const { data, error } = useTable<AgentSetting>('agent_settings');
  const skills = useTable<Skill>('agent_skills', { order: 'created_at', ascending: true });
  const jobs = useTable<Job>('agent_jobs', { order: 'created_at', limit: 30 });
  const settings = useTable<Settings>('settings');
  const used = useQuery(['agent_jobs'], () => store.rpc('ai_requests_today') as Promise<number>);
  const { nameOf } = useClientNames();
  const { agentName } = useTeam();
  const ai = useAi(), app = useApp(), starts = useStarts();
  const cards = useScorecards();
  const [task, setTask] = useState<string | null>(null);
  const [run, setRun] = useState<string | null>(null);
  const [edit, setEdit] = useState<Agent | null>(null);
  const [teach, setTeach] = useState<Agent | null>(null);
  const limit = Number(settings.data?.[0]?.daily_ai_requests ?? 0), spent = Number(used.data ?? 0);
  const claudeOn = Number(settings.data?.[0]?.daily_claude_requests ?? 0) > 0;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const of = (id: string) => data.find((s) => s.agent_id === id);
  return (
    <>
      <Head title="Agents" actions={ai && used.data != null && <div style={{ width: 280 }} className="stack"><div className="row between small"><span className="muted">Free AI requests today</span><b className="num">{spent} of {limit}</b></div><div className="bar"><i className={spent >= limit ? 'bad' : spent > limit * 0.8 ? 'warn' : 'good'} style={{ width: `${limit ? Math.min(100, (spent / limit) * 100) : 100}%` }} /></div></div>}>
        {agentName('jarvis')} runs the team. Each agent has one job, and nothing goes live without you.
      </Head>
      {!starts && <Notice><>{app ? <><Link to="/tasks">Let your agents start by themselves</Link>. It is one setup, once. Until then, they work only when you ask in your AI app.</> : <><Link to="/integrations?ai=gemini">Connect Gemini for free</Link>, once, and your agents start when you assign a task.</>}</></Notice>}
      {TEAMS.map((t) => (
        <section key={t.id} className="stack" aria-label={t.name}>
          <div className="teamhead"><h2>{t.name}</h2><span className="muted small">{t.about}</span></div>
          <div className={`agents ${t.id === 'lead' ? 'top-agent' : ''}`}>{AGENTS.filter((a) => a.team === t.id).map((a) => {
            const s = of(a.id), working = jobs.data?.some((j) => j.agent_id === a.id && (j.status === 'running' || j.status === 'queued'));
            const schedule = !s?.enabled ? 'Off' : s.schedule === 'off' ? 'Only when asked' : s.schedule === 'daily' ? 'Every day' : `Every ${DAYS[a.weekday]}`;
            const on = skills.data?.filter((k) => k.agent_id === a.id && k.enabled).length ?? 0;
            const card = cards.data?.cards.find((c) => c.agent_id === a.id);
            return (
              <article key={a.id} className="panel agentcard">
                <div className="top"><AgentIcon id={a.id} large /><div><h3>{agentName(a.id)}</h3><span className="muted">{a.service}</span></div>
                  {working ? <Tag tone="info">Working</Tag> : !s?.enabled ? <Tag>Switched off</Tag> : ai || app ? <Tag tone="good">Ready</Tag> : <Tag tone="warn">Waiting for AI</Tag>}</div>
                <p>{a.about}</p>
                <dl><div><dt>Autonomy</dt><dd>Drafts only, you approve</dd></div><div><dt>Reports to</dt><dd>{a.id === 'jarvis' ? 'You' : agentName('jarvis')}</dd></div><div><dt>Runs</dt><dd>{schedule}{claudeOn && s?.ai === 'claude' && ', on Claude'}</dd></div>
                  {a.data.length > 0 && <div><dt>Data</dt><dd>{a.data.map((d) => sourceById(d)?.name).join(', ')}</dd></div>}
                  {a.id === 'jarvis' ? <div><dt>Manages</dt><dd>{SPECIALISTS.length} agents</dd></div> : <div><dt>Score</dt><dd>{card?.score == null ? 'No data yet' : <Link to="/kpis">{card.score} of 100</Link>}{card && card.openTasks > 0 && `, ${plural(card.openTasks, 'open task')}`}</dd></div>}</dl>
                <div className="acts"><button className="btn" onClick={() => setTeach(a)} aria-label={`Skills for ${agentName(a.id)}`}><BookOpen size={15} aria-hidden />{on ? `Skills (${on})` : 'Add skills'}</button><button className="btn" onClick={() => setEdit(a)} aria-label={`Set up ${agentName(a.id)}`}><Settings2 size={15} aria-hidden />Set up</button>
                  {ai ? <button className="btn" disabled={!s?.enabled} onClick={() => setRun(a.id)} aria-label={`Run ${agentName(a.id)}`}><Play size={15} aria-hidden />Run</button> : a.id !== 'jarvis' && <button className="btn" onClick={() => setTask(a.id)} aria-label={`Assign a task to ${agentName(a.id)}`}><ClipboardPlus size={15} aria-hidden />Assign task</button>}</div>
              </article>
            );
          })}</div>
        </section>
      ))}
      <Panel title="Recent runs">{!jobs.data ? <Loading /> : !jobs.data.length ? <Empty title="No runs yet." /> : <div className="list">{jobs.data.map((j) => <div key={j.id} style={{ alignItems: 'flex-start' }}><AgentIcon id={j.agent_id} /><div className="grow"><b>{agentName(j.agent_id)}, {nameOf(j.client_id)}</b><span className="muted small">{when(j.created_at)}</span>{(j.error || (j.result && j.agent_id !== 'jarvis')) && <p className="small" style={{ marginTop: 4 }}>{j.error || j.result}</p>}<RunDetails job={j} /></div><JobTag job={j} /></div>)}</div>}</Panel>
      {task && <TaskForm agentId={task} onClose={() => setTask(null)} />}
      {run && <RunAgentForm agentId={run} onClose={() => setRun(null)} />}
      {edit && of(edit.id) && <SetUp agent={edit} setting={of(edit.id)!} claudeOn={claudeOn} onClose={() => setEdit(null)} />}
      {teach && <Skills agent={teach} skills={skills.data?.filter((k) => k.agent_id === teach.id)} error={skills.error} onClose={() => setTeach(null)} />}
    </>
  );
}

function SetUp({ agent, setting, claudeOn, onClose }: { agent: Agent; setting: AgentSetting; claudeOn: boolean; onClose: () => void }) {
  const [avatar, setAvatar] = useState(setting.avatar);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await attempt(async () => setAvatar(await readPicture(file)));
  };
  return (
    <Modal title={`Set up ${setting.name || agent.name}`} onClose={onClose}>
      <Form submit="Save" onSubmit={async (d) => {
        await store.update('agent_settings', { agent_id: agent.id }, { name: d.name === agent.name ? '' : d.name, avatar, enabled: d.enabled === 'on', schedule: d.schedule, ai: d.ai, instructions: d.instructions });
        refresh('agent_settings'); toast('Saved'); onClose();
      }}>
        <div className="row">
          <AgentIcon id={agent.id} large picture={avatar} />
          <label className="btn file"><Upload size={15} aria-hidden />Change picture<input type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} /></label>
          {avatar && <button type="button" className="btn plain" onClick={() => setAvatar('')}>Use the original</button>}
        </div>
        <Field label="Name" hint={`Leave empty to use ${agent.name}.`}><input name="name" maxLength={40} defaultValue={setting.name} placeholder={agent.name} /></Field>
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={setting.enabled} />This agent can work</label>
        <Field label="Schedule" hint={agent.perClient ? 'Runs once for each active client that has this service.' : undefined}><select name="schedule" defaultValue={setting.schedule}><option value="off">Only when asked</option><option value="daily">Every day</option><option value="weekly">Every {DAYS[agent.weekday]}</option></select></Field>
        <Field label="AI" hint={claudeOn ? 'Claude charges for each request. After the daily number in Settings, this agent uses Gemini.' : 'Claude is off for the whole team. To turn it on, add your Claude key and a daily number in Settings. Until then this agent uses Gemini.'}><select name="ai" defaultValue={setting.ai}><option value="gemini">Gemini, free</option><option value="claude">Claude, paid</option></select></Field>
        <Field label="Your instructions"><textarea name="instructions" rows={5} maxLength={6000} defaultValue={setting.instructions} placeholder="How should this agent work for you?" /></Field>
      </Form>
    </Modal>
  );
}

function Skills({ agent, skills, error, onClose }: { agent: Agent; skills?: Skill[]; error: string; onClose: () => void }) {
  const { agentName } = useTeam();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setProblem('');
    try { await fn(); toast(ok); } catch (e) { setProblem((e as Error).message); }
    refresh('agent_skills'); setBusy(false);
  };
  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...e.target.files ?? []];
    e.target.value = '';
    if (files.length) void act(async () => {
      const found = (await Promise.all(files.map(readSkills))).flat(); // nothing is saved if one file cannot be read
      for (const s of found) await store.insert('agent_skills', { ...s, agent_id: agent.id, enabled: true });
    }, 'Skills added');
  };
  const size = skills?.filter((k) => k.enabled).reduce((n, k) => n + k.content.length, 0) ?? 0;
  return (
    <Modal title={`Skills for ${agentName(agent.id)}`} onClose={onClose}>
      <div className="stack">
        <p className="muted">A skill is a file that teaches this agent how you want something done, such as a checklist or a method. The agent follows it from its next run.</p>
        {!skills ? error ? <Notice tone="bad">{error}</Notice> : <Loading /> : !skills.length ? <Empty title="No skills yet." /> : (
          <div className="skills">{skills.map((k) => (
            <div key={k.id}>
              <input type="checkbox" checked={k.enabled} disabled={busy} aria-label={`Use ${k.title}`} onChange={() => act(() => store.update('agent_skills', { id: k.id }, { enabled: !k.enabled }), k.enabled ? 'Skill turned off' : 'Skill turned on')} />
              <details><summary>{k.title}</summary><pre>{k.content}</pre></details>
              <button className="btn plain icon" disabled={busy} aria-label={`Remove ${k.title}`} onClick={() => { if (sure(`Remove "${k.title}"?`)) void act(() => store.remove('agent_skills', k.id), 'Skill removed'); }}><Trash2 size={16} /></button>
            </div>
          ))}</div>
        )}
        {problem && <Notice tone="bad">{problem}</Notice>}
        <div className="row"><label className={`btn primary file ${busy ? 'off' : ''}`}><Upload size={16} aria-hidden />{busy ? 'Working' : 'Upload skills'}<input type="file" multiple disabled={busy} accept=".md,.markdown,.txt,.zip,.skill" onChange={upload} /></label>
          <span className="muted small num">{size.toLocaleString()} of {MAX_SKILL.toLocaleString()} characters in use</span></div>
        <p className="muted small">Use .md or .txt files, or a .zip or .skill package. Only the text is used. Add only skills you trust, because the agent follows them.</p>
      </div>
    </Modal>
  );
}
