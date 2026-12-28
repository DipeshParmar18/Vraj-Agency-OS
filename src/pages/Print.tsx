import { Printer } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { invoiceTotals, lineAmount, longDate, monthName, proposalTotals, upiLink, type Agreement, type Invoice, type Party, type Proposal, type Report } from '../../shared/deals.js';
import { businessOf, useInvoices, withParties } from '../lib/deals.js';
import { exact, setCurrency } from '../lib/format.js';
import { isDemo, useTable } from '../lib/store.js';
import type { Client, Settings } from '../lib/types.js';
import { Empty, Loading, Notice } from '../ui/bits.js';

const TABLES: Record<string, string> = { proposal: 'proposals', agreement: 'agreements', report: 'reports', invoice: 'invoices' };

/** A clean page for the client. The browser's print window saves it as a PDF, so no paid tool is needed. */
export function Print() {
  const { kind = '', id = '' } = useParams();
  const table = TABLES[kind];
  const rows = useTable<any>(table ?? 'settings', table ? { eq: { id } } : {});
  const settings = useTable<Settings>('settings'), clients = useTable<Client>('clients');
  const { data: money } = useInvoices();
  const row = rows.data?.[0], s = settings.data?.[0];
  if (s) setCurrency(s.currency);
  const c = clients.data?.find((x) => x.id === row?.client_id), b = businessOf(s);
  const name = row && `${row.number?.replaceAll('/', '-') || kind} ${row.bill_to?.name ?? row.to_name ?? c?.name ?? ''}`.trim();
  useEffect(() => { if (name) document.title = name; }, [name]);
  const error = rows.error || settings.error || clients.error;
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!rows.data || !s || !clients.data || !money) return <Loading />;
  if (!table || !row) return <Empty title="This document was not found." />;
  const from: Party = { name: b.business_name, address: b.business_address, email: b.business_email, phone: b.business_phone, gstin: b.business_gstin };
  return (
    <>
      <div className="papertools"><span className="muted small">{isDemo ? 'Sample document. ' : ''}In the print window, choose Save as PDF.</span><button className="btn primary" onClick={() => window.print()}><Printer size={16} aria-hidden />Print or save as PDF</button></div>
      {kind === 'proposal' && <ProposalPaper p={row} from={from} tax={b.business_gstin ? Number(b.tax_percent) : 0} />}
      {kind === 'agreement' && <AgreementPaper a={row} client={c?.name ?? ''} from={from} />}
      {kind === 'report' && <ReportPaper r={row} client={c?.name ?? ''} from={from} />}
      {kind === 'invoice' && <InvoicePaper i={withParties(row, b, s.currency, c)} due={row.status === 'draft' ? null : money.find((x) => x.id === row.id)?.due ?? null} />}
    </>
  );
}

const Paper = ({ from, title, side, children }: { from: Party; title: string; side?: ReactNode; children: ReactNode }) => (
  <article className="paper">
    <div className="from"><div><img src="/icon.svg" alt="" /><div><b>{from.name}</b>{from.address && <div className="pre muted">{from.address}</div>}<div className="muted">{[from.email, from.phone].filter(Boolean).join(', ')}</div>{from.gstin && <div className="muted">GSTIN {from.gstin}</div>}</div></div><div>{side}</div></div>
    <h1>{title}</h1>{children}
  </article>
);
const Points = ({ text }: { text: string }) => <ul>{text.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ul>;
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>;

function ProposalPaper({ p, from, tax }: { p: Proposal; from: Party; tax: number }) {
  const t = proposalTotals(p.items);
  return (
    <Paper from={from} title={p.title} side={p.valid_until && <span className="muted">Offer stands until<br />{longDate(p.valid_until)}</span>}>
      <p>Prepared for <b>{p.to_name}</b></p>
      {p.goal && <Part title="What you want"><p className="pre">{p.goal}</p></Part>}
      {p.scope && <Part title="What we will do"><Points text={p.scope} /></Part>}
      {p.timeline && <Part title="When"><Points text={p.timeline} /></Part>}
      <Part title="Price"><table><thead><tr><th>Service</th><th className="r">Price</th></tr></thead><tbody>{p.items.map((i, n) => <tr key={n}><td>{i.text}{Number(i.qty) !== 1 && ` × ${i.qty}`}</td><td className="r num">{exact(lineAmount(i))} {i.monthly ? 'a month' : 'one time'}</td></tr>)}
        {t.monthly > 0 && <tr><td><b>Each month</b></td><td className="r num"><b>{exact(t.monthly)}</b></td></tr>}{t.once > 0 && <tr><td><b>One time</b></td><td className="r num"><b>{exact(t.once)}</b></td></tr>}</tbody></table>{tax > 0 && <p className="muted" style={{ marginTop: 8 }}>{tax}% GST is added to these prices.</p>}</Part>
      {p.terms && <Part title="Terms"><Points text={p.terms} /></Part>}
    </Paper>
  );
}

const AgreementPaper = ({ a, client, from }: { a: Agreement; client: string; from: Party }) => (
  <Paper from={from} title={a.title}>
    <section className="long"><p className="pre">{a.body}</p></section>
    <div className="sign"><div><b>{from.name}</b><div className="muted">Name, signature and date</div></div><div><b>{client}</b><div className="muted">{a.signed_on ? `Signed by ${a.signed_by} on ${longDate(a.signed_on)}` : 'Name, signature and date'}</div></div></div>
  </Paper>
);

const ReportPaper = ({ r, client, from }: { r: Report; client: string; from: Party }) => (
  <Paper from={from} title={`Report for ${monthName(r.month)}`}>
    <p>Prepared for <b>{client}</b></p>
    {r.summary && <Part title="Summary"><p className="pre">{r.summary}</p></Part>}
    {r.figures.length > 0 && <section className="long"><h2>Results</h2><table><thead><tr><th>Measure</th><th className="r">This month</th><th className="r">Month before</th><th className="r">Change</th></tr></thead><tbody>{r.figures.map((f) => <tr key={f.source + f.label}><td>{f.label} <span className="muted">{f.source}</span></td><td className="r num">{f.value}</td><td className="r num">{f.before || '-'}</td><td className="r num">{f.change == null ? '-' : Math.abs(f.change) < 0.005 ? 'Same' : `${f.change > 0 ? '+' : '−'}${Math.abs(f.change * 100).toFixed(0)}%`}</td></tr>)}</tbody></table></section>}
    {r.work_done && <Part title="What we did"><Points text={r.work_done} /></Part>}
    {r.next_steps && <Part title="What comes next"><Points text={r.next_steps} /></Part>}
  </Paper>
);

function InvoicePaper({ i, due }: { i: Invoice; due: number | null }) {
  const f = i.bill_from, to = i.bill_to, cur = f.currency, t = invoiceTotals(i);
  const amount = due ?? t.total, open = i.status !== 'cancelled' && amount > 0;
  return (
    <Paper from={f} title={t.taxes.length ? 'Tax invoice' : 'Invoice'} side={i.status === 'draft' ? <b>Draft, not issued</b> : i.status === 'cancelled' ? <b>Cancelled</b> : due === 0 ? <b>Paid</b> : null}>
      <div className="sides">
        <div><h2>Bill to</h2><b>{to.name}</b>{to.contact && <div>{to.contact}</div>}{to.address && <div className="pre">{to.address}</div>}{to.state && <div>{to.state}</div>}{to.gstin && <div>GSTIN {to.gstin}</div>}</div>
        <div><h2>Details</h2><div>Number: <b>{i.number || 'Given when issued'}</b></div><div>Date: {longDate(i.issue_date)}</div><div>Pay by: {longDate(i.due_date)}</div>{t.taxes.length > 0 && to.state && <div>Place of supply: {to.state}</div>}</div>
      </div>
      <section><table><thead><tr><th>Description</th>{f.sac && <th>SAC</th>}<th className="r">Quantity</th><th className="r">Price</th><th className="r">Amount</th></tr></thead><tbody>{i.items.map((x, n) => <tr key={n}><td>{x.text}</td>{f.sac && <td>{f.sac}</td>}<td className="r num">{x.qty}</td><td className="r num">{exact(Number(x.price), cur)}</td><td className="r num">{exact(lineAmount(x), cur)}</td></tr>)}</tbody></table>
        <div className="sums num" style={{ marginTop: 14 }}>{t.taxes.length > 0 && <><span>Amount before tax</span><span>{exact(t.subtotal, cur)}</span></>}{t.taxes.map(([label, n]) => [<span key={label}>{label}</span>, <span key={`${label}n`}>{exact(n, cur)}</span>])}<span className="all">Total</span><span className="all">{exact(t.total, cur)}</span>{due != null && due > 0 && due < t.total && <><span>Paid so far</span><span>{exact(t.total - due, cur)}</span><span className="all">Still to pay</span><span className="all">{exact(due, cur)}</span></>}</div></section>
      {open && (f.upi || f.bank) && <Part title="How to pay"><div className="pay">{f.upi && cur === 'INR' && i.status === 'issued' && <Qr text={upiLink(f.upi, f.name ?? '', amount, i.number)} />}<div>{f.upi && <div>UPI: <b>{f.upi}</b></div>}{f.bank && <div className="pre" style={{ marginTop: 6 }}>{f.bank}</div>}</div></div></Part>}
      {i.notes && <Part title="Note"><p className="pre">{i.notes}</p></Part>}
      {t.taxes.length > 0 && <div className="sign"><div style={{ gridColumn: 2 }}><b>For {f.name}</b><div className="muted">Authorised signature</div></div></div>}
    </Paper>
  );
}

function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <svg viewBox={`-4 -4 ${n + 8} ${n + 8}`} role="img" aria-label="QR code to pay by UPI" shapeRendering="crispEdges"><path d={d} fill="#000" /></svg>;
}
