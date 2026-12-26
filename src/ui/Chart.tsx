import { useEffect, useRef, useState } from 'react';
import type { MetricDef } from '../../shared/metrics.js';
import { day, metric } from '../lib/format.js';

/** One daily series: line, crosshair on hover, and a table for anyone who prefers one. */
export function Chart({ points, def }: { points: { date: string; value: number }[]; def: MetricDef }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const H = 220, L = 58, R = 8, T = 14, B = 26;
  const raw = Math.max(...points.map((p) => p.value), 0.0001);
  const unit = 10 ** Math.floor(Math.log10(raw));
  const max = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((m) => m >= raw) ?? raw;
  const x = (i: number) => L + (points.length < 2 ? 0 : (i / (points.length - 1)) * (width - L - R));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const step = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(width / 110))));
  const p = at == null ? null : points[at];
  return (
    <div className="chart">
      <div ref={box}>
        <svg height={H} role="img" aria-label={`${def.label} by day, ${day(points[0].date)} to ${day(points.at(-1)!.date)}`}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left - L) / (width - L - R)) * (points.length - 1))))); }}
          onPointerLeave={() => setAt(null)}>
          {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={width - R} y1={y(max * f)} y2={y(max * f)} stroke="var(--line)" /><text x={L - 10} y={y(max * f) + 4} textAnchor="end">{metric(max * f, def.format)}</text></g>)}
          {points.map((q, i) => i % step === 0 && i <= points.length - 1 - step / 2 && <text key={q.date} x={x(i)} y={H - 6} textAnchor={i ? 'middle' : 'start'}>{day(q.date)}</text>)}
          <polyline points={points.map((q, i) => `${x(i)},${y(q.value)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {p && at != null && <><line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="var(--line-strong)" /><circle cx={x(at)} cy={y(p.value)} r={5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} /></>}
        </svg>
      </div>
      {p && at != null && <div className="tip" style={x(at) > width / 2 ? { right: width - x(at) + 30 } : { left: x(at) + 30 }}><b className="num">{metric(p.value, def.format)}</b> <span className="muted">{day(p.date)}</span></div>}
      <details className="small" style={{ marginTop: 8 }}>
        <summary className="muted">Show as a table</summary>
        <div className="md" style={{ maxHeight: 240, overflow: 'auto', marginTop: 8 }}>
          <table><thead><tr><th>Date</th><th>{def.label}</th></tr></thead><tbody>{[...points].reverse().map((q) => <tr key={q.date}><td>{day(q.date)}</td><td>{metric(q.value, def.format)}</td></tr>)}</tbody></table>
        </div>
      </details>
    </div>
  );
}
