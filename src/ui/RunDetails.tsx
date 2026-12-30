import type { Job } from '../lib/types.js';

const time = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** What an agent is doing now, or did, step by step, and what the senior agent said about it. */
export function RunDetails({ job }: { job: Job }) {
  const steps = job.steps ?? [], busy = job.status === 'queued' || job.status === 'running';
  if (!busy && !steps.length && job.review_score == null) return null;
  return (
    <div className="run">
      {busy && <span className="small" role="status">{steps.length ? `${steps.at(-1)!.text}…` : 'Waiting to start…'}</span>}
      {job.status === 'done' && job.review_score != null && <span className="small"><b>Senior check: {job.review_score} of 10.</b> {job.review_note}</span>}
      {steps.length > 0 && (
        <details className="more"><summary>{steps.length === 1 ? '1 step' : `${steps.length} steps`}</summary>
          <ol>{steps.map((s, i) => <li key={i}><span className="muted num">{time(s.at)}</span> {s.text}</li>)}</ol>
        </details>)}
    </div>
  );
}
