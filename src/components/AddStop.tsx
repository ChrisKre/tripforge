'use client';
import { useEffect, useState } from 'react';
import { useBackend, type Place } from '@/lib/backend';

export type { Place } from '@/lib/backend';

/** "+ Add stop" → search box with city/airport results (geocoding with an offline airport fallback). */
export default function AddStop({ onPick, label = '+ Add a stop here' }: { onPick: (p: Place) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const backend = useBackend();
  const pick = async (p: Place) => {
    if (p.resolve) {
      setResolving(true);
      const r = await p.resolve().catch(() => null);
      setResolving(false);
      if (!r) return;
      p = r;
    }
    onPick(p);
    setOpen(false);
    setQ('');
  };

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    setLoading(true);
    const h = setTimeout(() => {
      backend.geocode(q).then(setResults).catch(() => setResults([])).finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(h);
  }, [q, backend]);

  if (!open) return <button className="text-xs font-medium text-accent hover:underline" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="rounded-xl border border-accent bg-panel p-2">
      <div className="flex gap-2">
        <input className="field flex-1" autoFocus placeholder="City or airport, e.g. Nashville or BNA" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && results[0]) pick(results[0]); }} />
        <button className="btn" onClick={() => { setOpen(false); setQ(''); }}>Cancel</button>
      </div>
      {(loading || resolving) && <p className="mt-1 text-xs text-muted">{resolving ? 'Locating…' : 'Searching…'}</p>}
      <ul className="mt-1">
        {results.map((r, i) => (
          <li key={`${r.name}${r.lat}${i}`}>
            <button className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-panel-2" onClick={() => pick(r)}>
              <span className="font-medium">{r.name}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{r.detail}</span>
              <span className="shrink-0 text-xs text-muted">{r.resolve ? '' : r.airports.join(' ') || 'no airport nearby'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
