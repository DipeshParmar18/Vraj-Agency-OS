import { Link } from 'react-router';
import { useClients } from '../lib/hooks.js';
import { isFlag } from '../lib/insights.js';
import { plural } from '../lib/format.js';
import { Empty, Head, HealthBar, Loading, Notice } from '../ui/bits.js';
import { InsightList } from '../ui/InsightList.js';

/** Every problem across the clients, in one place. */
export function Flags() {
  const { data, error } = useClients();
  const flagged = data?.filter((c) => c.status !== 'ended').map((c) => ({ c, flags: c.insights.filter(isFlag) })).filter((x) => x.flags.length)
    .sort((a, b) => b.flags.filter((f) => f.tone === 'bad').length - a.flags.filter((f) => f.tone === 'bad').length || b.flags.length - a.flags.length);
  return (
    <>
      <Head title="Flags">Late tasks, goals that are behind and data that stopped syncing, across every client.</Head>
      {error ? <Notice tone="bad">{error}</Notice> : !flagged ? <Loading /> : !flagged.length ? <div className="panel"><Empty title={data!.length ? 'Nothing is flagged.' : 'No clients yet.'}>{data!.length ? 'No late tasks, missed goals or broken data.' : <Link className="btn primary" to="/clients">Add a client</Link>}</Empty></div>
        : flagged.map(({ c, flags }) => (
          <section key={c.id} className="panel clip">
            <header><div><h2><Link className="quiet" to={`/clients/${c.id}`}>{c.name}</Link></h2><span className="muted small">{plural(flags.length, 'flag')}</span></div><div className="meter"><HealthBar health={c.health} /></div></header>
            <InsightList items={flags} />
          </section>
        ))}
    </>
  );
}
