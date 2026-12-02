'use client';
import { useState } from 'react';
import { aud, useDialogs } from '@/lib/backend';
import { fmtAge, fmtDate } from '@/lib/dates';
import { airport, nearbyAirports } from '@/lib/geo';
import type { StopResult } from '@/lib/engine';
import type { Stop } from '@/lib/types';

interface Props {
  s: StopResult;
  isHome: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  betweenDrives: boolean;
  includeHotels: boolean;
  minNights: number;
  focused: boolean;
  onChange: (patch: Partial<Stop>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}

export default function StopCard({ s, isHome, canMoveUp, canMoveDown, betweenDrives, includeHotels, minNights, focused, onChange, onRemove, onMove }: Props) {
  const { stop } = s;
  const [editName, setEditName] = useState(false);
  const [addingAirport, setAddingAirport] = useState(false);
  const [code, setCode] = useState('');
  const [showHotels, setShowHotels] = useState(false);
  const dialogs = useDialogs();
  const suggestions = nearbyAirports(stop).filter((a) => !stop.airports.includes(a.iata));
  const hotelMode = stop.hotel?.mode ?? (isHome ? 'none' : 'auto');
  const min = stop.minNights ?? minNights;

  const addAirport = (iata: string) => {
    const c = iata.trim().toUpperCase();
    if (!airport(c) || stop.airports.includes(c)) return;
    onChange({ airports: [...stop.airports, c] });
    setCode('');
    setAddingAirport(false);
  };

  return (
    <section id={`stop-${s.index}`} className={`rounded-2xl border bg-panel p-3 sm:p-4 ${focused ? 'border-accent' : 'border-line'}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-white">
          {isHome ? '⌂' : s.index}
        </div>
        <div className="min-w-0 flex-1">
          {editName ? (
            <input
              className="field w-full font-semibold" autoFocus defaultValue={stop.name}
              onBlur={(e) => { onChange({ name: e.target.value.trim() || stop.name }); setEditName(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            />
          ) : (
            <button className="block max-w-full truncate text-left font-semibold hover:underline" onClick={() => setEditName(true)} title="Rename">
              {stop.name}
            </button>
          )}
          <div className="text-sm text-muted">
            {isHome
              ? fmtDate(s.checkIn, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
              : `${fmtDate(s.checkIn)} → ${fmtDate(s.checkOut)}`}
            {stop.locked && <span className="ml-2 chip">🔒 fixed dates</span>}
          </div>
        </div>
        {!isHome && (
          <div className="flex shrink-0 items-center gap-1">
            <button className="btn px-2 py-1" aria-label="Fewer nights" disabled={stop.nights <= 0} onClick={() => onChange({ nights: Math.max(0, stop.nights - 1) })}>−</button>
            <div className="w-14 text-center text-sm leading-tight">
              <div className="text-base font-semibold">{stop.nights}</div>
              <div className={`text-[11px] ${stop.nights < min ? 'text-bad' : 'text-muted'}`}>night{stop.nights === 1 ? '' : 's'}</div>
            </div>
            <button className="btn px-2 py-1" aria-label="More nights" onClick={() => onChange({ nights: stop.nights + 1 })}>+</button>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {stop.airports.map((a) => (
          <span key={a} className="chip" title={airport(a)?.name}>
            ✈ {a}
            <button aria-label={`Remove ${a}`} className="text-muted hover:text-bad" onClick={() => onChange({ airports: stop.airports.filter((x) => x !== a) })}>×</button>
          </span>
        ))}
        {!stop.airports.length && <span className="text-xs text-warn">No airport: this stop can only be reached by road.</span>}
        {addingAirport ? (
          <span className="flex flex-wrap items-center gap-1">
            <input className="field w-20 py-0.5 text-sm uppercase" placeholder="IATA" maxLength={3} autoFocus value={code}
              onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addAirport(code); if (e.key === 'Escape') setAddingAirport(false); }} />
            {suggestions.slice(0, 5).map((a) => (
              <button key={a.iata} className="chip hover:border-accent" title={a.name} onClick={() => addAirport(a.iata)}>
                + {a.iata} <span className="text-muted">{Math.round(a.km)} km</span>
              </button>
            ))}
          </span>
        ) : (
          <button className="chip text-accent hover:border-accent" onClick={() => setAddingAirport(true)}>+ airport</button>
        )}
      </div>

      {!isHome && (
        <div className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 text-muted">Stay</span>
            <select className="field py-0.5" value={hotelMode} onChange={(e) => onChange({ hotel: { ...stop.hotel, mode: e.target.value as 'auto' | 'manual' | 'none' } })}>
              <option value="auto">Cheapest hotel</option>
              <option value="manual">Own booking / Airbnb</option>
              <option value="none">No cost (staying with someone, included…)</option>
            </select>
            {hotelMode === 'auto' && s.hotel && (
              <span className="min-w-0 truncate">
                <span className="font-medium">{aud(s.hotel.totalAud)}</span>
                <span className="text-muted"> · {s.hotel.name}{s.hotel.rating ? ` ${s.hotel.rating.toFixed(1)}` : ''}{s.hotel.approx ? ' · from other dates' : ''}</span>
              </span>
            )}
            {hotelMode === 'auto' && !s.hotel && s.nights > 0 && <span className="text-muted">no hotel prices yet</span>}
            {hotelMode === 'auto' && !includeHotels && <span className="chip">not in total</span>}
          </div>
          {hotelMode === 'manual' && (
            <div className="flex flex-wrap items-center gap-2 pl-16">
              <input className="field w-28" type="number" min={0} placeholder="Total A$" defaultValue={stop.hotel?.manualAud ?? ''}
                onBlur={(e) => onChange({ hotel: { ...stop.hotel!, mode: 'manual', manualAud: e.target.value === '' ? undefined : Number(e.target.value) } })} />
              <input className="field min-w-40 flex-1" placeholder="Name" defaultValue={stop.hotel?.label ?? ''} onBlur={(e) => onChange({ hotel: { ...stop.hotel!, mode: 'manual', label: e.target.value } })} />
              <input className="field min-w-40 flex-1" placeholder="Link" defaultValue={stop.hotel?.url ?? ''} onBlur={(e) => onChange({ hotel: { ...stop.hotel!, mode: 'manual', url: e.target.value } })} />
            </div>
          )}
          {hotelMode === 'auto' && s.hotelOptions.length > 1 && (
            <div className="pl-16">
              <button className="text-xs text-accent" onClick={() => setShowHotels((v) => !v)}>{showHotels ? 'Hide' : 'Show'} {s.hotelOptions.length} hotels</button>
              {showHotels && (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {s.hotelOptions.slice(0, 12).map((h) => (
                    <li key={h.id} className="flex gap-2">
                      <span className="w-16 shrink-0 text-right font-medium">{aud((h.totalAud / h.nights) * s.nights)}</span>
                      <span className="min-w-0 truncate">{h.url ? <a className="hover:underline" href={h.url} target="_blank" rel="noreferrer">{h.name}</a> : h.name}</span>
                      <span className="shrink-0 text-muted">{h.rating?.toFixed(1)} · {h.provider} · {fmtAge(h.fetchedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!stop.locked} onChange={(e) => onChange({ locked: e.target.checked })} /> Fixed dates
            </label>
            <label className="flex items-center gap-1.5">
              Min nights
              <input className="field w-14 py-0.5" type="number" min={0} value={stop.minNights ?? ''} placeholder={String(minNights)}
                onChange={(e) => onChange({ minNights: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
            </label>
            {betweenDrives ? (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={stop.keepCar ?? stop.nights <= 2} onChange={(e) => onChange({ keepCar: e.target.checked })} /> Keep rental car here
              </label>
            ) : (
              <label className="flex items-center gap-1.5">
                Car days
                <input className="field w-14 py-0.5" type="number" min={0} value={stop.carDays ?? ''} placeholder="0"
                  onChange={(e) => onChange({ carDays: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
              </label>
            )}
            {s.carAud > 0 && <span className="text-muted">car {aud(s.carAud)}</span>}
            <span className="ml-auto flex gap-1">
              <button className="btn px-2 py-0.5 text-xs" disabled={!canMoveUp} onClick={() => onMove(-1)} aria-label="Move up">↑</button>
              <button className="btn px-2 py-0.5 text-xs" disabled={!canMoveDown} onClick={() => onMove(1)} aria-label="Move down">↓</button>
              <button className="btn px-2 py-0.5 text-xs text-bad" onClick={async () => { if (await dialogs.confirm(`Remove ${stop.name} from the trip?`, { ok: 'Remove', danger: true })) onRemove(); }}>Remove</button>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
