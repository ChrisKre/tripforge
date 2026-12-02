'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aud, useBackend, useDialogs, type Bundle, type StreamEvent, type TripSummary } from '@/lib/backend';
import { addDays, fmtDate } from '@/lib/dates';
import {
  applyDates, buildIndex, computeTrip, legKey, legSettings, neededSearches, optimiseDates, schedule, settingsOf, type NeededSearch,
} from '@/lib/engine';
import { nearbyAirports } from '@/lib/geo';
import { uid } from '@/lib/templates';
import type { DriveQuote, FlightQuote, HotelQuote, LegSettings, SearchJob, SearchRecord, Stop, Traveller, Trip, TripDoc } from '@/lib/types';
import type { Place } from './AddStop';
import LegCard from './LegCard';
import { CostBreakdown, Optimiser, Providers, SettingsPanel } from './SidePanels';
import StopCard from './StopCard';
import TripMap from './TripMap';

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';
interface SearchState { running: boolean; total: number; done: number; found: number; messages: string[] }

const jobKey = (j: SearchJob) =>
  j.kind === 'flight' ? `f|${j.origins.join(',')}|${j.dests.join(',')}|${j.date}|${j.pax}` : j.kind === 'hotel' ? `h|${j.placeKey}|${j.checkIn}|${j.nights}` : `d|${j.key}`;

/** Remove leg settings for stop pairs that no longer exist. */
function pruneLegs(doc: TripDoc): TripDoc {
  const keep = new Set(doc.stops.slice(1).map((s, i) => legKey(doc.stops[i], s)));
  return { ...doc, legs: Object.fromEntries(Object.entries(doc.legs).filter(([k]) => keep.has(k))) };
}

function useStoredFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(initial);
  useEffect(() => {
    try {
      const s = localStorage.getItem(key);
      if (s !== null) setV(s === '1');
    } catch { /* storage unavailable */ }
  }, [key]);
  return [v, (nv: boolean) => {
    setV(nv);
    try { localStorage.setItem(key, nv ? '1' : '0'); } catch { /* storage unavailable */ }
  }];
}

export default function Planner({ initialTrip, initialTrips }: { initialTrip: Trip; initialTrips: TripSummary[] }) {
  const backend = useBackend();
  const dialogs = useDialogs();
  const [trip, setTrip] = useState(initialTrip);
  const [trips, setTrips] = useState(initialTrips);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [bundleSig, setBundleSig] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [search, setSearch] = useState<SearchState>({ running: false, total: 0, done: 0, found: 0, messages: [] });
  const [autoSearch, setAutoSearch] = useStoredFlag('tp.autoSearch', true);
  const [focus, setFocus] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const version = useRef(0);
  const attempted = useRef(new Set<string>());
  const doc = trip.doc;

  // ------------------------------------------------------------------ editing + autosave
  const updateDoc = useCallback((fn: (d: TripDoc) => TripDoc) => {
    version.current++;
    setTrip((t) => ({ ...t, doc: pruneLegs(fn(t.doc)) }));
    setSaveState('dirty');
  }, []);

  useEffect(() => {
    if (saveState !== 'dirty') return;
    const v = version.current;
    const h = setTimeout(async () => {
      setSaveState('saving');
      try {
        await backend.saveTrip(trip.id, { doc: trip.doc });
        setSaveState(version.current === v ? 'saved' : 'dirty');
      } catch {
        setSaveState('error');
      }
    }, 700);
    return () => clearTimeout(h);
  }, [trip.doc, trip.id, saveState]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (saveState !== 'saved') e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saveState]);

  // ------------------------------------------------------------------ quotes
  const sched = useMemo(() => schedule(doc), [doc]);
  const sig = useMemo(() => {
    const airports = [...new Set(doc.stops.flatMap((s) => s.airports))].sort().join(',');
    const places = doc.stops.map((s) => `${s.lat.toFixed(2)},${s.lon.toFixed(2)}`).join('|');
    return `${airports}|${places}|${doc.startDate}|${sched.checkIn[sched.checkIn.length - 1]}`;
  }, [doc, sched]);

  useEffect(() => {
    let cancelled = false;
    const h = setTimeout(() => {
      backend.quotes(doc).then((b) => { if (!cancelled) { setBundle(b); setBundleSig(sig); } }).catch((e) => console.error(e));
    }, bundle ? 400 : 0);
    return () => { cancelled = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const idx = useMemo(() => buildIndex(bundle ?? { flights: [], hotels: [], drives: [], searches: [], fx: { audPerUsd: 1.42, day: '', source: 'loading' } }, doc.settings.fxAudPerUsd), [bundle, doc.settings.fxAudPerUsd]);
  const result = useMemo(() => computeTrip(doc, idx), [doc, idx]);
  const suggestion = useMemo(() => optimiseDates(doc, idx, result), [doc, idx, result]);
  const needed = useMemo(() => neededSearches(doc, idx, result, { withFlex: false }), [doc, idx, result]);
  const neededFlex = useMemo(() => neededSearches(doc, idx, result, { withFlex: true }).filter((n) => n.job.kind === 'flight' && !needed.some((m) => jobKey(m.job) === jobKey(n.job))), [doc, idx, result, needed]);
  const providers = useMemo(() => bundle?.providers ?? [], [bundle]);
  const flightProviders = providers.filter((p) => p.enabled && p.kinds.includes('flight'));
  const hotelProviders = providers.filter((p) => p.enabled && p.kinds.includes('hotel'));

  // ------------------------------------------------------------------ live search
  const runSearch = useCallback(async (items: NeededSearch[] | SearchJob[], explicit = true) => {
    const jobs = items.map((x) => ('job' in x ? x.job : x));
    if (!jobs.length) return;
    jobs.forEach((j) => attempted.current.add(jobKey(j)));
    setSearch({ running: true, total: jobs.length, done: 0, found: 0, messages: [] });
    const doneJobs = new Set<string>();
    const onEvent = (ev: StreamEvent) => {
      if (ev.type === 'result') {
        const flights = ev.flights as FlightQuote[];
        const hotels = ev.hotels as HotelQuote[];
        const s = ev.search as SearchRecord;
        setBundle((b) => (b ? { ...b, flights: [...b.flights, ...flights], hotels: [...b.hotels, ...hotels], searches: [...b.searches, s] } : b));
        setSearch((st) => ({ ...st, found: st.found + flights.length + hotels.length }));
      } else if (ev.type === 'drive') {
        const d: DriveQuote = { key: ev.key as string, km: ev.km as number, hours: ev.hours as number, provider: ev.provider as string, fetchedAt: ev.fetchedAt as string };
        setBundle((b) => (b ? { ...b, drives: [...b.drives.filter((x) => x.key !== d.key), d] } : b));
      } else if (ev.type === 'error' || ev.type === 'skipped' || ev.type === 'fatal') {
        const msg = `${ev.provider ?? ''}: ${(ev.error ?? ev.reason) as string}`;
        setSearch((st) => ({ ...st, messages: st.messages.includes(msg) ? st.messages : [...st.messages, msg] }));
      }
      if (ev.job) {
        const k = jobKey(ev.job as SearchJob);
        if (!doneJobs.has(k)) { doneJobs.add(k); setSearch((st) => ({ ...st, done: doneJobs.size })); }
      }
    };
    try {
      await backend.search(jobs, onEvent, { explicit });
    } catch (e) {
      setSearch((st) => ({ ...st, messages: [...st.messages, String(e)] }));
    }
    const fresh = await backend.providers().catch(() => null);
    if (fresh) setBundle((b) => (b ? { ...b, providers: fresh } : b));
    setSearch((st) => ({ ...st, running: false, done: st.total }));
  }, [backend]);

  // Auto-search: new routes/dates with no stored price at all (and road distances), a few at a time.
  useEffect(() => {
    if (!autoSearch || search.running || !bundle || bundleSig !== sig) return;
    const jobs = needed.filter((n) => n.reason === 'missing' && (n.job.kind === 'drive' || (n.job.kind === 'flight' && flightProviders.length > 0)) && !attempted.current.has(jobKey(n.job))).slice(0, 6);
    if (!jobs.length) return;
    const h = setTimeout(() => runSearch(jobs, false), 1200);
    return () => clearTimeout(h);
  }, [autoSearch, search.running, bundle, bundleSig, sig, needed, flightProviders.length, runSearch]);

  // ------------------------------------------------------------------ edit operations
  const setStop = (i: number, patch: Partial<Stop>) => updateDoc((d) => ({ ...d, stops: d.stops.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));

  const setLeg = (i: number, patch: Partial<LegSettings>) => updateDoc((d) => {
    const cur = legSettings(d, i);
    const next: LegSettings = { ...cur, ...patch };
    for (const k of Object.keys(patch) as Array<keyof LegSettings>) if (patch[k] === undefined) delete next[k];
    return { ...d, legs: { ...d.legs, [legKey(d.stops[i], d.stops[i + 1])]: next } };
  });

  const insertStop = (after: number, p: Place) => updateDoc((d) => {
    const prevLeg = legSettings(d, after);
    const airports = p.airports.length ? p.airports.slice(0, 3) : nearbyAirports(p).slice(0, 2).map((a) => a.iata);
    const stop: Stop = { id: uid('s'), name: p.name, lat: p.lat, lon: p.lon, nights: Math.max(2, d.settings.minNights), airports };
    const stops = [...d.stops.slice(0, after + 1), stop, ...d.stops.slice(after + 1)];
    const base: LegSettings = { travellers: prevLeg.travellers, flexDays: prevLeg.flexDays, mode: prevLeg.mode };
    const legs = { ...d.legs };
    delete legs[legKey(d.stops[after], d.stops[after + 1])];
    const tmp = { ...d, stops, legs };
    legs[legKey(stops[after], stop)] = { ...base, mode: legSettings({ ...tmp, legs: {} }, after).mode };
    legs[legKey(stop, stops[after + 2])] = { ...base, mode: legSettings({ ...tmp, legs: {} }, after + 1).mode };
    return { ...d, stops, legs };
  });

  const removeStop = (i: number) => updateDoc((d) => {
    const before = legSettings(d, i - 1);
    const stops = d.stops.filter((_, k) => k !== i);
    const legs = { ...d.legs, [legKey(stops[i - 1], stops[i])]: { travellers: before.travellers, flexDays: before.flexDays, mode: 'fly' as const } };
    const res = { ...d, stops, legs };
    if (!stops[i - 1].airports.length || !stops[i].airports.length) legs[legKey(stops[i - 1], stops[i])].mode = 'drive';
    return res;
  });

  const moveStop = (i: number, dir: -1 | 1) => updateDoc((d) => {
    const j = i + dir;
    if (j <= 0 || j >= d.stops.length - 1) return d;
    const stops = [...d.stops];
    [stops[i], stops[j]] = [stops[j], stops[i]];
    return { ...d, stops };
  });

  /** Moves leg i's departure by `days`, shortening/lengthening the stops on either side. */
  const shiftLeg = (i: number, days: number) => updateDoc((d) => {
    const stops = d.stops.map((s) => ({ ...s }));
    let startDate = d.startDate;
    if (i === 0) startDate = addDays(startDate, days);
    else stops[i].nights += days;
    if (i + 1 < stops.length - 1) stops[i + 1].nights -= days;
    if (stops.some((s) => s.nights < 0)) { void dialogs.alert('Not possible: a stop would get fewer than 0 nights.'); return d; }
    return { ...d, startDate, stops };
  });

  const setTravellers = (t: Traveller[]) => updateDoc((d) => {
    const added = t.filter((x) => !d.travellers.some((y) => y.id === x.id)).map((x) => x.id);
    const ids = new Set(t.map((x) => x.id));
    const legs: Record<string, LegSettings> = {};
    d.stops.slice(1).forEach((s, k) => {
      const cur = legSettings(d, k);
      const tr = [...cur.travellers.filter((x) => ids.has(x)), ...added];
      legs[legKey(d.stops[k], s)] = { ...cur, travellers: tr.length ? tr : [t[0].id] };
    });
    return { ...d, travellers: t, legs };
  });

  // ------------------------------------------------------------------ trips
  const switchTrip = async (id: string) => {
    setMenu(false);
    if (saveState !== 'saved') await backend.saveTrip(trip.id, { doc: trip.doc });
    backend.openTrip(id);
  };
  const newTrip = async (copy: boolean) => {
    setMenu(false);
    const name = await dialogs.prompt(copy ? 'Name of the copy (to compare variants):' : 'Name of the new trip:', copy ? `${trip.name} (variant)` : 'New trip');
    if (!name) return;
    if (saveState !== 'saved') await backend.saveTrip(trip.id, { doc: trip.doc });
    const t = await backend.createTrip({ name, copyFrom: copy ? trip : undefined });
    backend.openTrip(t.id);
  };
  const renameTrip = async () => {
    setMenu(false);
    const name = await dialogs.prompt('Trip name:', trip.name);
    if (!name) return;
    await backend.saveTrip(trip.id, { name });
    setTrip((t) => ({ ...t, name }));
    setTrips((ts) => ts.map((x) => (x.id === trip.id ? { ...x, name } : x)));
  };
  const deleteTrip = async () => {
    setMenu(false);
    if (trips.length < 2) { await dialogs.alert('This is your only trip, so it cannot be deleted.'); return; }
    if (!(await dialogs.confirm(`Delete “${trip.name}”? This cannot be undone.`, { ok: 'Delete', danger: true }))) return;
    await backend.deleteTrip(trip.id);
    backend.openTrip(trips.find((t) => t.id !== trip.id)!.id);
  };
  const makePrimary = async () => {
    await backend.saveTrip(trip.id, { primary: true });
    setTrip((t) => ({ ...t, primary: true }));
    setTrips((ts) => ts.map((x) => ({ ...x, primary: x.id === trip.id })));
  };

  // ------------------------------------------------------------------ render
  const settings = settingsOf(doc);
  const updates = needed.filter((n) => n.job.kind !== 'hotel' || hotelProviders.length);
  const paidUpdates = updates.filter((n) => n.job.kind !== 'drive').length;
  const flexLeft = neededFlex.length;

  return (
    <div className="gutter mx-auto max-w-[1400px] pb-24">
      <header className="sticky-top z-[1000] mb-4 border-b border-line bg-bg/95 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative min-w-0">
            <button className="flex max-w-full items-center gap-1 truncate text-lg font-semibold" onClick={() => setMenu((v) => !v)}>
              {trip.name} <span className="text-muted">▾</span>
            </button>
            <div className="text-xs text-muted">
              {fmtDate(doc.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} – {fmtDate(result.endDate, { day: 'numeric', month: 'short' })}
              {' · '}{doc.stops.length - 2} stops · {doc.travellers.length} travellers
              {' · '}<span className={saveState === 'error' ? 'text-bad' : ''}>{saveState === 'saved' ? 'saved' : saveState === 'error' ? 'not saved!' : 'saving…'}</span>
            </div>
            {menu && (
              <div className="absolute left-0 top-full z-[1001] mt-1 w-72 rounded-xl border border-line bg-panel p-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                {trips.map((t) => (
                  <button key={t.id} className={`flex w-full justify-between rounded-lg px-3 py-1.5 text-left text-sm hover:bg-panel-2 ${t.id === trip.id ? 'font-semibold' : ''}`} onClick={() => switchTrip(t.id)}>
                    <span className="truncate">{t.name}</span>{t.primary && <span className="text-xs text-good">daily</span>}
                  </button>
                ))}
                <div className="my-1 border-t border-line" />
                <button className="w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-panel-2" onClick={() => newTrip(true)}>Duplicate as variant…</button>
                <button className="w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-panel-2" onClick={() => newTrip(false)}>New empty trip…</button>
                <button className="w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-panel-2" onClick={renameTrip}>Rename…</button>
                <button className="w-full rounded-lg px-3 py-1.5 text-left text-sm text-bad hover:bg-panel-2" onClick={deleteTrip}>Delete trip</button>
                {backend.logout && <button className="w-full rounded-lg px-3 py-1.5 text-left text-sm text-muted hover:bg-panel-2" onClick={() => backend.logout!()}>Sign out</button>}
              </div>
            )}
          </div>
          <div className="ml-auto flex items-center gap-4">
            <div className="text-right">
              <div className="text-2xl font-bold leading-tight">{aud(result.totals.total)}</div>
              <div className="text-xs text-muted">
                {result.perPerson.length > 1 ? result.perPerson.map((p) => `${p.name.replace(/\s*\(.*\)$/, '')} ${aud(p.aud)}`).join(' · ') : 'total'}
              </div>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 text-sm">
            {result.missing > 0 && <span className="chip border-bad text-bad">{result.missing} leg{result.missing > 1 ? 's' : ''} without price</span>}
            {result.stale > 0 && <span className="chip border-warn text-warn">{result.stale} old price{result.stale > 1 ? 's' : ''}</span>}
            {!flightProviders.length && bundle && <span className="chip border-warn text-warn">No live flight source configured: showing stored prices only</span>}
            <span className="flex-1" />
            {search.running ? (
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-28 overflow-hidden rounded-full bg-panel-2"><span className="block h-1.5 bg-accent transition-all" style={{ width: `${(search.done / Math.max(1, search.total)) * 100}%` }} /></span>
                <span className="text-xs text-muted">searching {search.done}/{search.total} · {search.found} prices</span>
              </span>
            ) : (
              <button className="btn btn-primary" disabled={!updates.length} onClick={() => runSearch(updates)}
                title={updates.map((u) => u.label).join('\n')}>
                {updates.length ? `Update prices (${paidUpdates} search${paidUpdates === 1 ? '' : 'es'})` : 'Prices up to date'}
              </button>
            )}
          </div>
          {search.messages.length > 0 && !search.running && (
            <div className="w-full rounded-lg bg-warn-soft px-3 py-1.5 text-xs text-warn">
              {search.messages.slice(0, 3).join(' · ')}
              <button className="ml-2 underline" onClick={() => setSearch((s) => ({ ...s, messages: [] }))}>dismiss</button>
            </div>
          )}
        </div>
      </header>

      <div className="planner-grid">
        <div style={{ gridArea: 'map' }}>
          <TripMap stops={result.stops} legs={result.legs} onSelect={(i) => { setFocus(i); document.getElementById(`stop-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} />
        </div>

        <main style={{ gridArea: 'main' }} className="min-w-0">
          {result.stops.map((s, i) => (
            <Fragment key={s.stop.id}>
              <StopCard
                s={s}
                isHome={i === 0 || i === result.stops.length - 1}
                canMoveUp={i > 1 && i < result.stops.length - 1}
                canMoveDown={i > 0 && i < result.stops.length - 2}
                betweenDrives={i > 0 && i < result.legs.length && result.legs[i - 1].settings.mode === 'drive' && result.legs[i].settings.mode === 'drive'}
                includeHotels={settings.includeHotels}
                minNights={settings.minNights}
                focused={focus === i}
                onChange={(p) => setStop(i, p)}
                onRemove={() => removeStop(i)}
                onMove={(dir) => moveStop(i, dir)}
              />
              {i < result.legs.length && (
                <LegCard
                  leg={result.legs[i]}
                  idx={idx}
                  settings={settings}
                  travellers={doc.travellers}
                  busy={search.running}
                  onChange={(p) => setLeg(i, p)}
                  onShift={(days) => shiftLeg(i, days)}
                  onSearch={(withFlex) => {
                    const l = result.legs[i];
                    const span = withFlex ? l.settings.flexDays : 0;
                    const jobs: SearchJob[] = [];
                    for (let k = -span; k <= span; k++) jobs.push({ kind: 'flight', origins: l.from.airports, dests: l.to.airports, date: addDays(l.date, k), pax: l.pax, maxStops: l.settings.maxStops, bags: settings.checkedBagsPerPerson });
                    runSearch(jobs);
                  }}
                  onInsertStop={(p) => insertStop(i, p)}
                />
              )}
            </Fragment>
          ))}
        </main>

        <aside style={{ gridArea: 'side' }} className="min-w-0 space-y-4">
          <CostBreakdown r={result} />
          <Optimiser s={suggestion} r={result} busy={search.running} flexSearches={flexLeft}
            onApply={() => suggestion && updateDoc((d) => applyDates(d, suggestion))}
            onSearchFlex={() => runSearch(neededFlex.slice(0, 40))} />
          {hotelProviders.length > 0 && settings.includeHotels && (
            <section className="rounded-2xl border border-line bg-panel px-4 py-3 text-sm">
              <button className="btn w-full justify-center" disabled={search.running} onClick={() => runSearch(needed.filter((n) => n.job.kind === 'hotel'))}>
                Search hotels for all stops ({needed.filter((n) => n.job.kind === 'hotel').length})
              </button>
            </section>
          )}
          <SettingsPanel doc={doc} isPrimary={trip.primary} autoSearch={autoSearch} setAutoSearch={setAutoSearch}
            onPrimary={makePrimary}
            onTravellers={setTravellers}
            onChange={({ startDate, ...patch }) => updateDoc((d) => ({ ...d, ...(startDate ? { startDate } : {}), settings: { ...d.settings, ...patch } }))} />
          <Providers providers={providers} fxSource={bundle?.fx.source ?? '…'} note={backend.sourcesNote} />
        </aside>
      </div>
    </div>
  );
}
