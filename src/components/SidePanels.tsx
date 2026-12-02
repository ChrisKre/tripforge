'use client';
import { useState } from 'react';
import { aud, useDialogs } from '@/lib/backend';
import { fmtDate } from '@/lib/dates';
import type { DateSuggestion, TripResult } from '@/lib/engine';
import type { ProviderInfo, Traveller, TripDoc, TripSettings } from '@/lib/types';

export function Panel({ title, children, right, defaultOpen = true }: { title: string; children: React.ReactNode; right?: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <header className="flex items-center gap-2 px-4 py-3">
        <button className="flex-1 text-left font-semibold" onClick={() => setOpen((v) => !v)}>{open ? '▾' : '▸'} {title}</button>
        {right}
      </header>
      {open && <div className="border-t border-line px-4 py-3 text-sm">{children}</div>}
    </section>
  );
}

export function CostBreakdown({ r }: { r: TripResult }) {
  const rows: Array<[string, number]> = [['Flights (incl. bag fees)', r.totals.flights], ['Fuel', r.totals.ground], ['Car hire', r.totals.car], ['Hotels', r.totals.hotels]];
  return (
    <Panel title="Cost breakdown">
      <table className="w-full">
        <tbody>
          {rows.map(([k, v]) => <tr key={k}><td className="py-0.5 text-muted">{k}</td><td className="text-right">{aud(v)}</td></tr>)}
          <tr className="border-t border-line font-semibold"><td className="pt-1">Total</td><td className="pt-1 text-right">{aud(r.totals.total)}</td></tr>
        </tbody>
      </table>
      <div className="mt-3 space-y-0.5">
        {r.perPerson.map((p) => <div key={p.id} className="flex justify-between"><span className="text-muted">{p.name}</span><span>{aud(p.aud)}</span></div>)}
      </div>
      <p className="mt-3 text-xs text-muted">1 USD = A${r.audPerUsd.toFixed(3)}. Shared costs (car, hotel) are split between the people on that leg or at that stop.</p>
    </Panel>
  );
}

export function Optimiser({ s, r, onApply, onSearchFlex, flexSearches, busy }: { s: DateSuggestion | null; r: TripResult; onApply: () => void; onSearchFlex: () => void; flexSearches: number; busy: boolean }) {
  const changes = s ? r.legs.map((l, i) => ({ l, shift: s.shifts[i] })).filter((x) => x.shift !== 0) : [];
  return (
    <Panel title="Cheaper dates">
      {!s && <p className="text-muted">Give some flights a flexible range (leg details → “Flexible ±”) to let the optimiser move dates.</p>}
      {s && !changes.length && <p className="text-muted">Your dates are already the cheapest combination of the prices found so far.</p>}
      {s && changes.length > 0 && (
        <>
          <p>Moving {changes.length === 1 ? 'this flight' : 'these flights'} saves <span className="font-semibold text-good">{aud(s.saving)}</span> (flights + hotel nights):</p>
          <ul className="my-2 space-y-1">
            {changes.map(({ l, shift }) => (
              <li key={l.key} className="flex justify-between gap-2">
                <span className="truncate">{l.from.name} → {l.to.name}</span>
                <span className="shrink-0">{fmtDate(l.date, { day: 'numeric', month: 'short' })} → <b>{fmtDate(s.grid[l.index].find((g) => g.shift === shift)!.date, { day: 'numeric', month: 'short' })}</b></span>
              </li>
            ))}
          </ul>
          <button className="btn btn-primary" onClick={onApply}>Apply new dates</button>
        </>
      )}
      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
        <span className="flex-1 text-xs text-muted">The optimiser only uses prices already found. {flexSearches ? `${flexSearches} flexible-date searches are still missing.` : 'All flexible dates are searched.'}</span>
        {flexSearches > 0 && <button className="btn" disabled={busy} onClick={onSearchFlex}>Search them</button>}
      </div>
    </Panel>
  );
}

export function SettingsPanel({ doc, isPrimary, onChange, onTravellers, onPrimary, autoSearch, setAutoSearch }: {
  doc: TripDoc; isPrimary: boolean;
  onChange: (patch: Partial<TripSettings> & { startDate?: string }) => void;
  onTravellers: (t: Traveller[]) => void;
  onPrimary: () => void;
  autoSearch: boolean; setAutoSearch: (v: boolean) => void;
}) {
  const s = doc.settings;
  const dialogs = useDialogs();
  const num = (v: string) => (v === '' ? undefined : Number(v));
  return (
    <Panel title="Trip settings" defaultOpen={false}>
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
        <span className="text-muted">Start date</span>
        <input className="field" type="date" value={doc.startDate} onChange={(e) => e.target.value && onChange({ startDate: e.target.value })} />
        <span className="self-start pt-1.5 text-muted">Travellers</span>
        <div className="space-y-1">
          {doc.travellers.map((t, i) => (
            <div key={t.id} className="flex gap-1">
              <input className="field flex-1" defaultValue={t.name} onBlur={(e) => onTravellers(doc.travellers.map((x) => (x.id === t.id ? { ...x, name: e.target.value || x.name } : x)))} />
              <button className="btn px-2" disabled={doc.travellers.length < 2} aria-label={`Remove ${t.name}`}
                onClick={async () => { if (await dialogs.confirm(`Remove ${t.name} from the trip?`, { ok: 'Remove', danger: true })) onTravellers(doc.travellers.filter((x) => x.id !== t.id)); }}>×</button>
              {i === doc.travellers.length - 1 && null}
            </div>
          ))}
          <button className="text-xs text-accent" onClick={() => onTravellers([...doc.travellers, { id: `t${Math.random().toString(36).slice(2, 9)}`, name: `Traveller ${doc.travellers.length + 1}` }])}>+ Add traveller (joins every leg)</button>
        </div>
        <span className="text-muted">Count hotels</span>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.includeHotels} onChange={(e) => onChange({ includeHotels: e.target.checked })} /> include cheapest hotels in the total</label>
        <span className="text-muted">Min. hotel rating</span>
        <input className="field w-20" type="number" min={0} max={10} step={0.5} value={s.minHotelRating} onChange={(e) => onChange({ minHotelRating: Number(e.target.value) })} />
        <span className="text-muted">Checked bags</span>
        <div className="flex items-center gap-2">
          <input className="field w-16" type="number" min={0} max={3} value={s.checkedBagsPerPerson} onChange={(e) => onChange({ checkedBagsPerPerson: Number(e.target.value) })} />
          <span className="text-xs text-muted">per person; US carriers charge ≈US${s.defaultBagUsd} each way</span>
        </div>
        <span className="text-muted">Min. nights</span>
        <input className="field w-16" type="number" min={0} value={s.minNights} onChange={(e) => onChange({ minNights: Number(e.target.value) })} />
        <span className="text-muted">Price is old after</span>
        <div className="flex items-center gap-2"><input className="field w-20" type="number" min={1} value={s.ttlHours} onChange={(e) => onChange({ ttlHours: Number(e.target.value) || 24 })} /> <span className="text-xs text-muted">hours</span></div>
        <span className="text-muted">Car hire</span>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          US$<input className="field w-16" type="number" value={s.car.perDayUsd} onChange={(e) => onChange({ car: { ...s.car, perDayUsd: Number(e.target.value) } })} />/day,
          one-way US$<input className="field w-16" type="number" value={s.car.oneWayDropUsd} onChange={(e) => onChange({ car: { ...s.car, oneWayDropUsd: Number(e.target.value) } })} />
        </div>
        <span className="text-muted">Fuel</span>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <input className="field w-14" type="number" step={0.5} value={s.car.litresPer100km} onChange={(e) => onChange({ car: { ...s.car, litresPer100km: Number(e.target.value) } })} /> L/100 km,
          US$<input className="field w-16" type="number" step={0.1} value={s.car.fuelUsdPerGallon} onChange={(e) => onChange({ car: { ...s.car, fuelUsdPerGallon: Number(e.target.value) } })} />/gal
        </div>
        <span className="text-muted">AUD per USD</span>
        <input className="field w-24" type="number" step={0.01} placeholder="live rate" value={s.fxAudPerUsd ?? ''} onChange={(e) => onChange({ fxAudPerUsd: num(e.target.value) })} />
        <span className="text-muted">Auto-search</span>
        <label className="flex items-center gap-2"><input type="checkbox" checked={autoSearch} onChange={(e) => setAutoSearch(e.target.checked)} /> search new routes/dates automatically (max 6 at a time)</label>
        <span className="text-muted">Daily refresh</span>
        {isPrimary ? <span className="text-xs text-good">This trip is re-priced every day.</span> : <button className="btn w-fit" onClick={onPrimary}>Re-price this trip daily</button>}
      </div>
    </Panel>
  );
}

export function Providers({ providers, fxSource, note }: { providers: ProviderInfo[]; fxSource: string; note?: string }) {
  return (
    <Panel title="Price sources" defaultOpen={false}>
      <ul className="space-y-2">
        {providers.map((p) => {
          const pct = p.monthlyLimit ? Math.min(100, (p.usedThisMonth / p.monthlyLimit) * 100) : 0;
          const period = p.period === 'day' ? 'today' : 'this month';
          return (
            <li key={p.id}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{p.label}</span>
                <span className={`text-xs ${p.enabled ? 'text-good' : 'text-muted'}`}>{p.enabled ? (p.monthlyLimit ? `${p.usedThisMonth}/${p.monthlyLimit} ${period}` : `${p.usedThisMonth} ${period}`) : 'not connected'}</span>
              </div>
              {p.enabled && p.monthlyLimit > 0 && <div className="mt-1 h-1.5 rounded-full bg-panel-2"><div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: pct > 85 ? 'var(--bad)' : 'var(--accent)' }} /></div>}
              <p className="mt-0.5 text-xs text-muted">{p.note}</p>
            </li>
          );
        })}
        <li className="text-xs text-muted">{note} AUD per USD (for car costs): {fxSource}.</li>
      </ul>
    </Panel>
  );
}
