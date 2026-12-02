'use client';
import { useEffect, useMemo, useState } from 'react';
import { aud, useBackend } from '@/lib/backend';
import { addDays, fmtAge, fmtDate } from '@/lib/dates';
import { flightOptions, pickKey, type LegOption, type LegResult, type QuoteIndex } from '@/lib/engine';
import type { LegSettings, Traveller, TripSettings } from '@/lib/types';
import AddStop, { type Place } from './AddStop';
import Sparkline from './Sparkline';

interface Props {
  leg: LegResult;
  idx: QuoteIndex;
  settings: TripSettings;
  travellers: Traveller[];
  busy: boolean;
  onChange: (patch: Partial<LegSettings>) => void;
  onShift: (days: number) => void;
  onSearch: (withFlex: boolean) => void;
  onInsertStop: (p: Place) => void;
}

const STATUS: Record<LegResult['status'], { cls: string; text: string }> = {
  ok: { cls: 'bg-good-soft text-good', text: 'live' },
  stale: { cls: 'bg-warn-soft text-warn', text: 'old price' },
  missing: { cls: 'bg-bad-soft text-bad', text: 'no price yet' },
  indicative: { cls: 'bg-warn-soft text-warn', text: 'indicative only' },
  manual: { cls: 'bg-panel-2 text-muted', text: 'own price' },
  'pick-gone': { cls: 'bg-warn-soft text-warn', text: 'chosen flight not offered' },
};

function OptionRow({ o, chosen, onPick }: { o: LegOption; chosen: boolean; onPick?: () => void }) {
  return (
    <li>
      <label className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 ${chosen ? 'bg-accent-soft' : 'hover:bg-panel-2'}`}>
        {onPick && <input type="radio" className="mt-1" checked={chosen} onChange={onPick} />}
        <span className="w-20 shrink-0 text-right">
          <span className="font-semibold">{aud(o.totalAud)}</span>
          {o.bagAud > 0 && <span className="block text-[11px] text-muted">incl. {aud(o.bagAud)} bags</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{o.label}</span>
          <span className="block truncate text-xs text-muted">{o.sub}</span>
        </span>
        <span className="shrink-0 text-right text-[11px] text-muted">
          {o.provider}
          {o.fetchedAt && <span className="block">{fmtAge(o.fetchedAt)}</span>}
          {o.indicative && <span className="block text-warn">indicative</span>}
          {o.scaled && <span className="block" title="Price was for another party size and has been scaled">scaled</span>}
          {o.quote?.url && <a className="block text-accent" href={o.quote.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>open ↗</a>}
        </span>
      </label>
    </li>
  );
}

export default function LegCard({ leg, idx, settings, travellers, busy, onChange, onShift, onSearch, onInsertStop }: Props) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [history, setHistory] = useState<Array<{ t: string; v: number }> | null>(null);
  const backend = useBackend();
  const ls = leg.settings;
  const fly = ls.mode === 'fly';
  const st = STATUS[leg.status];
  const canFly = leg.from.airports.length > 0 && leg.to.airports.length > 0;

  // Cheapest fare per date around the planned date, from quotes already stored (no API calls).
  const strip = useMemo(() => {
    if (!fly || !canFly) return [];
    const span = Math.max(3, Math.min(7, ls.flexDays || 0));
    return Array.from({ length: 2 * span + 1 }, (_, k) => {
      const s = k - span;
      const opts = flightOptions(idx, leg.from, leg.to, addDays(leg.date, s), leg.pax, settings, ls.maxStops);
      const best = opts.find((o) => !o.indicative) ?? opts[0];
      return { s, date: addDays(leg.date, s), aud: best?.totalAud ?? null, indicative: !!best?.indicative };
    });
  }, [fly, canFly, idx, leg.from, leg.to, leg.date, leg.pax, settings, ls.maxStops, ls.flexDays]);
  const stripMin = Math.min(...strip.map((x) => x.aud ?? Infinity));

  const histKey = `${leg.from.airports.join(',')}|${leg.to.airports.join(',')}|${leg.date}|${idx.flights.size}`;
  useEffect(() => {
    if (!open || !fly || !canFly) return;
    let cancelled = false;
    backend.history(leg.from.airports, leg.to.airports, leg.date).then((h) => {
      if (cancelled) return;
      // Normalise to this leg's party size so searches for different party sizes are comparable.
      // One point per day (the cheapest), so different sources searched on the same day don't zig-zag.
      const byDay = new Map<string, { t: string; v: number }>();
      for (const p of h) {
        const v = (p.minAud / p.pax) * leg.pax;
        const day = p.fetchedAt.slice(0, 10);
        const cur = byDay.get(day);
        if (!cur || v < cur.v) byDay.set(day, { t: `${day}T12:00:00Z`, v });
      }
      setHistory([...byDay.values()].sort((a, b) => a.t.localeCompare(b.t)));
    }).catch(() => setHistory([]));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, histKey]);

  const visible = showAll ? leg.options : leg.options.slice(0, 6);
  const toggleTraveller = (id: string) => {
    const set = new Set(ls.travellers);
    if (set.has(id)) set.delete(id); else set.add(id);
    if (set.size) onChange({ travellers: travellers.map((t) => t.id).filter((t) => set.has(t)) });
  };

  return (
    <div className="relative ml-3 border-l-2 border-dashed py-2 pl-5 sm:ml-[13px]" style={{ borderColor: fly ? 'var(--fly)' : 'var(--drive)' }}>
      <div className="rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <div className="flex overflow-hidden rounded-lg border border-line text-sm">
            <button className={`px-2.5 py-1 ${fly ? 'bg-accent text-white' : ''}`} disabled={!canFly} onClick={() => onChange({ mode: 'fly' })} title={canFly ? 'Fly' : 'Add airports to both stops to fly'}>✈ Fly</button>
            <button className={`px-2.5 py-1 ${!fly ? 'bg-accent text-white' : ''}`} onClick={() => onChange({ mode: 'drive' })}>🚗 Drive</button>
          </div>
          <span className="text-sm">
            {fmtDate(leg.date)}
            {leg.arriveDate !== leg.date && <span className="text-muted"> → arr. {fmtDate(leg.arriveDate)}</span>}
          </span>
          <span className="flex flex-wrap gap-1">
            {travellers.map((t) => (
              <button key={t.id} title={t.name} onClick={() => toggleTraveller(t.id)}
                className={`chip ${ls.travellers.includes(t.id) ? 'border-accent bg-accent-soft text-accent' : 'text-muted line-through'}`}>
                <span className="max-w-[9rem] truncate">{t.name}</span>
              </button>
            ))}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${st.cls}`}>
              {leg.status === 'ok' && leg.chosen?.fetchedAt ? `${leg.chosen.provider} · ${fmtAge(leg.chosen.fetchedAt)}` : st.text}
            </span>
            <span className="text-lg font-semibold">{aud(leg.costAud)}</span>
          </span>
        </div>

        <button className="flex w-full items-start gap-2 border-t border-line px-3 py-2 text-left text-sm hover:bg-panel-2" onClick={() => setOpen((v) => !v)}>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{leg.chosen ? leg.chosen.label : fly ? 'No fares stored for this date yet' : 'Drive'}</span>
            <span className="block truncate text-xs text-muted">
              {leg.chosen?.sub}
              {leg.carHire && ` · car hire ${leg.carHire.days} day${leg.carHire.days > 1 ? 's' : ''} ${aud(leg.carHire.aud)}${leg.carHire.dropAud ? ' incl. one-way fee' : ''}`}
            </span>
            {leg.alternative && (
              <span className="block text-xs text-muted">
                {leg.alternative.mode === 'drive' ? 'Driving' : 'Flying'} would be about {aud(leg.alternative.totalAud)}{leg.alternative.mode === 'drive' ? ' + car hire' : ''}
              </span>
            )}
          </span>
          <span className="shrink-0 text-xs text-accent">{open ? 'Close' : `${fly ? `${leg.options.filter((o) => o.kind === 'flight').length} fares · ` : ''}details`}</span>
        </button>

        {open && (
          <div className="space-y-4 border-t border-line p-3 text-sm">
            {fly && (
              <div>
                {leg.options.length ? (
                  <ul className="space-y-0.5">
                    {visible.map((o) => (
                      <OptionRow key={o.id} o={o} chosen={o.id === leg.chosen?.id}
                        onPick={o.kind === 'manual' ? undefined : () => onChange({ pick: { origin: o.quote!.origin, dest: o.quote!.dest, flights: o.quote!.flights || o.quote!.carrier }, manualAud: undefined })} />
                    ))}
                  </ul>
                ) : <p className="text-muted">No fares stored for {fmtDate(leg.date)} yet. Search now, or check the dates below.</p>}
                <div className="mt-1 flex flex-wrap gap-3 text-xs">
                  {leg.options.length > 6 && <button className="text-accent" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show fewer' : `Show all ${leg.options.length}`}</button>}
                  {ls.pick && <button className="text-accent" onClick={() => onChange({ pick: undefined })}>Always use the cheapest</button>}
                </div>
              </div>
            )}

            {fly && strip.length > 0 && (
              <div>
                <div className="mb-1 text-xs text-muted">Cheapest stored fare by departure day (tap to move this flight; the stops before and after change length)</div>
                <div className="flex gap-1 overflow-x-auto pb-1">
                  {strip.map((d) => (
                    <button key={d.s} disabled={d.s === 0} onClick={() => onShift(d.s)}
                      className={`min-w-[64px] rounded-lg border px-1.5 py-1 text-center text-xs ${d.s === 0 ? 'border-accent bg-accent-soft' : 'border-line hover:border-accent'} ${d.aud !== null && d.aud === stripMin ? 'font-semibold text-good' : ''}`}>
                      <div className="text-muted">{fmtDate(d.date, { weekday: 'short', day: 'numeric' })}</div>
                      <div>{d.aud === null ? '·' : `${d.indicative ? '~' : ''}${Math.round(d.aud).toLocaleString('en-AU')}`}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {fly && (
              <div>
                <div className="mb-1 text-xs text-muted">Price history for this date (cheapest per day, for {leg.pax} {leg.pax === 1 ? 'person' : 'people'})</div>
                {history ? <Sparkline points={history} /> : <p className="text-xs text-muted">Loading…</p>}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {fly && (
                <>
                  <label className="flex items-center gap-1.5">Flexible ±
                    <select className="field py-0.5" value={ls.flexDays} onChange={(e) => onChange({ flexDays: Number(e.target.value) })}>
                      {[0, 1, 2, 3, 4, 5, 7].map((n) => <option key={n} value={n}>{n} day{n === 1 ? '' : 's'}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">Stops
                    <select className="field py-0.5" value={ls.maxStops ?? ''} onChange={(e) => onChange({ maxStops: e.target.value === '' ? undefined : Number(e.target.value) })}>
                      <option value="">any</option><option value="0">nonstop</option><option value="1">≤ 1</option><option value="2">≤ 2</option>
                    </select>
                  </label>
                </>
              )}
              <label className="flex items-center gap-1.5">Arrives
                <select className="field py-0.5" value={ls.arriveDayOffset ?? 0} onChange={(e) => onChange({ arriveDayOffset: Number(e.target.value) || undefined })}>
                  {[-1, 0, 1, 2].map((n) => <option key={n} value={n}>{n === 0 ? 'same day' : n > 0 ? `+${n} day${n > 1 ? 's' : ''}` : '−1 day'}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1.5">Own price A$
                <input className="field w-24 py-0.5" type="number" min={0} placeholder="—" defaultValue={ls.manualAud ?? ''} key={`m${ls.manualAud ?? ''}`}
                  onBlur={(e) => onChange({ manualAud: e.target.value === '' ? undefined : Number(e.target.value) })} />
              </label>
            </div>

            {fly && canFly && (
              <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={busy} onClick={() => onSearch(false)}>Search {fmtDate(leg.date, { day: 'numeric', month: 'short' })} now</button>
                {ls.flexDays > 0 && <button className="btn" disabled={busy} onClick={() => onSearch(true)}>Search ±{ls.flexDays} days ({2 * ls.flexDays + 1} searches)</button>}
              </div>
            )}
            {leg.status === 'pick-gone' && ls.pick && <p className="text-xs text-warn">The flight you chose ({pickKey(ls.pick)}) is not in the latest results; the cheapest fare is used instead.</p>}
          </div>
        )}
      </div>
      <div className="mt-2">
        <AddStop onPick={onInsertStop} />
      </div>
    </div>
  );
}
