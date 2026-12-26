import { useState } from 'react';
import { when } from '../lib/format.js';
import { refresh, store, supabase, useQuery, useTable } from '../lib/store.js';
import type { AuditRow, Settings as Row } from '../lib/types.js';
import { attempt, Empty, Field, Form, Head, Loading, Notice, Panel, Tag, toast } from '../ui/bits.js';

const VERB: Record<string, string> = { insert: 'Added', update: 'Changed', delete: 'Deleted' };
const THING: Record<string, string> = { clients: 'client', leads: 'lead', work_items: 'draft', agent_settings: 'agent', settings: 'settings', members: 'access', connections: 'connection', client_sources: 'data source' };

export function Settings() {
  const { data } = useTable<Row>('settings');
  const log = useTable<AuditRow>('audit_log', { order: 'at', limit: 40 });
  const s = data?.[0];
  if (!s) return <Loading />;
  return (
    <>
      <Head title="Settings" />
      <div className="cols">
        <Panel title="Agency"><div className="pad">
          <Form submit="Save settings" onSubmit={async (d) => {
            try { new Intl.DateTimeFormat('en', { timeZone: d.timezone }); } catch { throw new Error('That time zone is not valid. Example: Asia/Kolkata'); }
            await store.update('settings', { id: true }, { currency: d.currency.toUpperCase(), timezone: d.timezone, monthly_ai_budget_usd: Number(d.budget), schedules_enabled: d.schedules === 'on', house_rules: d.house_rules, updated_at: new Date().toISOString() });
            refresh('settings'); toast('Settings saved');
          }}>
            <div className="two">
              <Field label="Currency"><input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue={s.currency} /></Field>
              <Field label="Time zone"><input name="timezone" required defaultValue={s.timezone} /></Field>
              <Field label="Monthly AI budget (USD)" hint="All agents, including Jarvis, stop when they reach it."><input name="budget" type="number" min={0} step="any" required defaultValue={s.monthly_ai_budget_usd} /></Field>
            </div>
            <label className="check"><input type="checkbox" name="schedules" defaultChecked={s.schedules_enabled} />Let agents run on their schedules</label>
            <Field label="Rules for every agent"><textarea name="house_rules" rows={6} maxLength={6000} defaultValue={s.house_rules} placeholder="For example: always write in Indian English. Never offer discounts." /></Field>
          </Form>
        </div></Panel>
        <TwoFactor />
      </div>
      <Panel title="Activity log">{log.error ? <Empty title={log.error} /> : !log.data ? <Loading /> : !log.data.length ? <Empty title="No activity yet." /> : <div className="list">{log.data.map((a) => <div key={a.id}><div className="grow">{VERB[a.action]} {THING[a.entity] ?? a.entity} {a.detail && <b style={{ display: 'inline' }}>{a.detail}</b>}</div><span className="muted small">{when(a.at)}</span></div>)}</div>}</Panel>
    </>
  );
}

function TwoFactor() {
  const factors = useQuery(['mfa'], async () => (supabase ? (await supabase.auth.mfa.listFactors()).data?.all ?? [] : []));
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const on = factors.data?.find((f) => f.status === 'verified');
  if (!supabase) return <Panel title="Two-factor sign-in"><div className="pad"><p className="muted">Available after you connect Supabase.</p></div></Panel>;
  const auth = supabase.auth;
  const start = () => attempt(async () => {
    for (const f of factors.data ?? []) if (f.status !== 'verified') await auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await auth.mfa.enroll({ factorType: 'totp', friendlyName: `App ${Date.now()}` });
    if (error) throw error;
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  });
  return (
    <Panel title="Two-factor sign-in" actions={on && <Tag tone="good">On</Tag>}><div className="pad stack">
      {on ? <><p className="muted">Sign-in needs your password and a code from your authenticator app.</p><button className="btn danger" style={{ justifySelf: 'start' }} onClick={() => { if (confirm('Turn off two-factor sign-in? Your account will be easier to break into.')) void attempt(async () => { const { error } = await auth.mfa.unenroll({ factorId: on.id }); if (error) throw error; refresh('mfa'); }, 'Two-factor is off'); }}>Turn off</button></>
        : !setup ? <><Notice tone="warn">Turn this on. A stolen password is then not enough to get in.</Notice><button className="btn primary" style={{ justifySelf: 'start' }} onClick={start}>Turn on</button></>
        : <Form submit="Confirm" extra={<button type="button" className="btn plain" onClick={() => setSetup(null)}>Cancel</button>} onSubmit={async (d) => { const { error } = await auth.mfa.challengeAndVerify({ factorId: setup.id, code: d.code }); if (error) throw new Error('That code did not work. Enter the newest one.'); setSetup(null); refresh('mfa'); toast('Two-factor is on'); }}>
            <p>Scan this with an authenticator app.</p><img className="qr" src={setup.qr} alt="QR code for your authenticator app" />
            <p className="small muted" style={{ overflowWrap: 'anywhere' }}>Or type this key: {setup.secret}</p>
            <Field label="6-digit code"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /></Field>
          </Form>}
    </div></Panel>
  );
}
