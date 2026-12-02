'use client';
import { aud } from '@/lib/client';

/** Tiny price-over-time chart: one point per search (cheapest fare), latest value labelled. */
export default function Sparkline({ points, width = 260, height = 56 }: { points: Array<{ t: string; v: number }>; width?: number; height?: number }) {
  if (points.length < 2) return <p className="text-xs text-muted">{points.length ? `One price so far: ${aud(points[0].v)}` : 'No price history yet.'}</p>;
  const xs = points.map((p) => Date.parse(p.t));
  const vs = points.map((p) => p.v);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [v0, v1] = [Math.min(...vs), Math.max(...vs)];
  const pad = 4;
  const sx = (x: number) => pad + ((x - x0) / Math.max(1, x1 - x0)) * (width - 2 * pad);
  const sy = (v: number) => height - pad - ((v - v0) / Math.max(1, v1 - v0)) * (height - 2 * pad);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(xs[i]).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  const first = points[0];
  const delta = last.v - first.v;
  return (
    <div className="flex items-center gap-3">
      <svg width={width} height={height} className="shrink-0 overflow-visible" role="img" aria-label="Price history">
        <path d={d} fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth={1.75} strokeLinejoin="round" />
        <circle cx={sx(xs[xs.length - 1])} cy={sy(last.v)} r={3} style={{ fill: 'var(--accent)' }} />
      </svg>
      <div className="text-xs leading-tight">
        <div className="font-semibold">{aud(last.v)}</div>
        <div className={delta > 0 ? 'text-bad' : delta < 0 ? 'text-good' : 'text-muted'}>
          {delta === 0 ? 'unchanged' : `${delta > 0 ? '+' : '−'}${aud(Math.abs(delta))}`} since {new Date(first.t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
        </div>
        <div className="text-muted">low {aud(v0)} · high {aud(v1)}</div>
      </div>
    </div>
  );
}
