import { when } from '../lib/format.js';
import { refresh, store, useTable } from '../lib/store.js';
import type { AuditRow, Settings as Row } from '../lib/types.js';
import { Empty, Field, Form, Head, Loading, Notice, Panel, toast } from '../ui/bits.js';

const VERB: Record<string, string> = { insert: 'Added', update: 'Changed', delete: 'Deleted' };
const THING: Record<string, string> = { clients: 'client', leads: 'lead', work_items: 'draft', agent_settings: 'agent', agent_skills: 'skill', settings: 'settings', connections: 'connection', client_sources: 'data source', proposals: 'proposal', agreements: 'agreement', invoices: 'invoice', payments: 'payment of' };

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
            await store.update('settings', { id: true }, { currency: d.currency.toUpperCase(), timezone: d.timezone, daily_ai_requests: Number(d.requests), daily_claude_requests: Number(d.claude), schedules_enabled: d.schedules === 'on', house_rules: d.house_rules, updated_at: new Date().toISOString() });
            refresh('settings'); toast('Settings saved');
          }}>
            <div className="two">
              <Field label="Currency"><input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue={s.currency} /></Field>
              <Field label="Time zone"><input name="timezone" required defaultValue={s.timezone} /></Field>
              <Field label="Free Gemini requests a day" hint="Gemini stops here. Google's free plan has allowed about 500."><input name="requests" type="number" min={0} max={100000} step={1} required defaultValue={s.daily_ai_requests} /></Field>
              <Field label="Paid Claude requests a day" hint="For the whole team. 0 keeps Claude off. Claude charges for each request and needs ANTHROPIC_API_KEY in your hosting settings. After this many, agents use Gemini."><input name="claude" type="number" min={0} max={1000} step={1} required defaultValue={s.daily_claude_requests} /></Field>
            </div>
            <label className="check"><input type="checkbox" name="schedules" defaultChecked={s.schedules_enabled} />Let agents run on their schedules</label>
            <Field label="Rules for every agent"><textarea name="house_rules" rows={6} maxLength={6000} defaultValue={s.house_rules} placeholder="For example: always write in Indian English. Never offer discounts." /></Field>
          </Form>
        </div></Panel>
        <Panel title="Free AI and privacy"><div className="pad stack">
          <Notice tone="warn">Gemini runs on Google's free plan. Google may use what Gemini reads and writes to improve its products, and people at Google may review it.</Notice>
          <p className="muted">Keep passwords, bank details and private client information out of briefs, notes and chats. Lead email addresses and phone numbers are not sent when the Sales agent reviews your leads.</p>
        </div></Panel>
      </div>
      <Panel title="Activity log">{log.error ? <Empty title={log.error} /> : !log.data ? <Loading /> : !log.data.length ? <Empty title="No activity yet." /> : <div className="list">{log.data.map((a) => <div key={a.id}><div className="grow">{VERB[a.action]} {THING[a.entity] ?? a.entity} {a.detail && <b style={{ display: 'inline' }}>{a.detail}</b>}</div><span className="muted small">{when(a.at)}</span></div>)}</div>}</Panel>
    </>
  );
}
