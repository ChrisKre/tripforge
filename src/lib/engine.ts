// Pricing engine: turns a trip document + the quotes in the database into dated legs and stays,
// the options per leg, the chosen option, totals and per-person shares. Pure functions, so the
// browser recalculates instantly on every edit and the server (cron) can reuse it.

import { addDays, ageHours, diffDays } from './dates';
import { airport, driveKey, estimateDrive, placeKey } from './geo';
import { bagFeeUsd, isShortHaulAmericas } from './bags';
import type {
  DriveQuote, FlightQuote, HotelQuote, LegSettings, QuoteBundle, SearchJob, Stop, TripDoc, TripSettings,
} from './types';

export const DEFAULT_SETTINGS: TripSettings = {
  includeHotels: true,
  checkedBagsPerPerson: 1,
  defaultBagUsd: 40,
  minNights: 1,
  minHotelRating: 7,
  ttlHours: 24,
  car: { perDayUsd: 55, oneWayDropUsd: 150, litresPer100km: 9, fuelUsdPerGallon: 3.4 },
};

/** Providers whose prices are cached/indicative: shown, but never preferred over a live fare. */
export const INDICATIVE_PROVIDERS = new Set(['travelpayouts', 'estimate']);

export const legKey = (a: Stop, b: Stop) => `${a.id}>${b.id}`;

export function settingsOf(doc: TripDoc): TripSettings {
  return { ...DEFAULT_SETTINGS, ...doc.settings, car: { ...DEFAULT_SETTINGS.car, ...doc.settings?.car } };
}

export function legSettings(doc: TripDoc, i: number): LegSettings {
  const a = doc.stops[i];
  const b = doc.stops[i + 1];
  const own = doc.legs[legKey(a, b)];
  if (own) return { ...own, flexDays: own.flexDays ?? 0, travellers: own.travellers.filter((t) => doc.travellers.some((x) => x.id === t)) };
  // Defaults: travellers of the previous leg (or everyone), fly unless it is a short same-country hop.
  const prev = i > 0 ? legSettings(doc, i - 1) : undefined;
  const km = Math.hypot(a.lat - b.lat, a.lon - b.lon) * 111;
  const sameCountry = airport(a.airports[0] ?? '')?.country === airport(b.airports[0] ?? '')?.country;
  const mode = !a.airports.length || !b.airports.length || (km < 450 && sameCountry) ? 'drive' : 'fly';
  return { mode, travellers: prev?.travellers ?? doc.travellers.map((t) => t.id), flexDays: 0 };
}

// ---------------------------------------------------------------- schedule

export interface Schedule {
  checkIn: string[];
  checkOut: string[];
}

export function schedule(doc: TripDoc): Schedule {
  const checkIn: string[] = [];
  const checkOut: string[] = [];
  let d = doc.startDate;
  doc.stops.forEach((s, i) => {
    checkIn.push(d);
    const out = addDays(d, Math.max(0, s.nights));
    checkOut.push(out);
    if (i < doc.stops.length - 1) d = addDays(out, legSettings(doc, i).arriveDayOffset ?? 0);
  });
  return { checkIn, checkOut };
}

// ---------------------------------------------------------------- quote index

export interface QuoteIndex {
  /** `${origin}|${dest}|${date}` → latest quotes per provider/pax. */
  flights: Map<string, FlightQuote[]>;
  /** placeKey → hotel quotes (latest search per check-in/nights). */
  hotels: Map<string, HotelQuote[]>;
  drives: Map<string, DriveQuote>;
  /** `${origin}|${dest}|${date}|${pax}` → latest live search time (freshness). */
  covered: Map<string, string>;
  hotelCovered: Map<string, string>;
  audPerUsd: number;
}

export function buildIndex(bundle: QuoteBundle, fxOverride?: number): QuoteIndex {
  // Keep only the latest search per provider + route + date + pax; older ones are history.
  const latest = new Map<string, string>();
  const live = bundle.flights.filter((q) => q.provider !== 'snapshot'); // snapshots are price history only
  for (const q of live) {
    const g = `${q.provider}|${q.origin}|${q.dest}|${q.date}|${q.pax}`;
    if (!latest.has(g) || latest.get(g)! < q.fetchedAt) latest.set(g, q.fetchedAt);
  }
  const flights = new Map<string, FlightQuote[]>();
  for (const q of live) {
    if (latest.get(`${q.provider}|${q.origin}|${q.dest}|${q.date}|${q.pax}`) !== q.fetchedAt) continue;
    const k = `${q.origin}|${q.dest}|${q.date}`;
    (flights.get(k) ?? flights.set(k, []).get(k)!).push(q);
  }

  const hotelLatest = new Map<string, string>();
  for (const h of bundle.hotels) {
    const g = `${h.provider}|${h.placeKey}|${h.checkIn}|${h.nights}|${h.guests}`;
    if (!hotelLatest.has(g) || hotelLatest.get(g)! < h.fetchedAt) hotelLatest.set(g, h.fetchedAt);
  }
  const hotels = new Map<string, HotelQuote[]>();
  for (const h of bundle.hotels) {
    if (hotelLatest.get(`${h.provider}|${h.placeKey}|${h.checkIn}|${h.nights}|${h.guests}`) !== h.fetchedAt) continue;
    (hotels.get(h.placeKey) ?? hotels.set(h.placeKey, []).get(h.placeKey)!).push(h);
  }

  const covered = new Map<string, string>();
  const hotelCovered = new Map<string, string>();
  for (const s of bundle.searches) {
    if (s.status === 'error' || INDICATIVE_PROVIDERS.has(s.provider)) continue;
    if (s.kind === 'flight' && s.date && s.pax) {
      for (const o of s.origins ?? []) for (const d of s.dests ?? []) {
        const k = `${o}|${d}|${s.date}|${s.pax}`;
        if (!covered.has(k) || covered.get(k)! < s.fetchedAt) covered.set(k, s.fetchedAt);
      }
    }
    if (s.kind === 'hotel' && s.placeKey && s.date) {
      const k = `${s.placeKey}|${s.date}|${s.nights}`;
      if (!hotelCovered.has(k) || hotelCovered.get(k)! < s.fetchedAt) hotelCovered.set(k, s.fetchedAt);
    }
  }

  return {
    flights, hotels, covered, hotelCovered,
    drives: new Map(bundle.drives.map((d) => [d.key, d])),
    audPerUsd: fxOverride || bundle.fx.audPerUsd,
  };
}

// ---------------------------------------------------------------- leg options

export interface LegOption {
  id: string;
  kind: 'flight' | 'drive' | 'manual';
  label: string;
  sub: string;
  /** Fare or driving cost for the party, AUD. */
  baseAud: number;
  /** Bag fees added on top (fares without bags). */
  bagAud: number;
  totalAud: number;
  provider: string;
  fetchedAt?: string;
  indicative: boolean;
  /** Price was for a different number of passengers and has been scaled. */
  scaled: boolean;
  quote?: FlightQuote;
  km?: number;
  hours?: number;
}

export function pickKey(q: { origin: string; dest: string; flights?: string; carrier?: string }): string {
  return `${q.origin}-${q.dest}:${q.flights || q.carrier}`;
}

function fmtDuration(min?: number): string {
  if (!min) return '';
  return `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}`;
}

function hhmm(iso?: string): string {
  return iso && iso.length >= 16 ? iso.slice(11, 16) : '';
}

export function flightOptions(
  idx: QuoteIndex, from: Stop, to: Stop, date: string, pax: number, settings: TripSettings, maxStops?: number,
): LegOption[] {
  const byFlight = new Map<string, LegOption>();
  for (const o of from.airports) for (const d of to.airports) {
    const quotes = idx.flights.get(`${o}|${d}|${date}`) ?? [];
    // Per provider prefer quotes priced for exactly this party size.
    const exactProviders = new Set(quotes.filter((q) => q.pax === pax).map((q) => q.provider));
    for (const q of quotes) {
      if (q.pax !== pax && exactProviders.has(q.provider)) continue;
      if (maxStops !== undefined && q.stops > maxStops) continue;
      const scaled = q.pax !== pax;
      const base = scaled ? (q.priceAud / q.pax) * pax : q.priceAud;
      const shortHaul = isShortHaulAmericas(airport(q.origin)?.country, airport(q.dest)?.country);
      const bagAud = !q.bagsIncluded && shortHaul
        ? bagFeeUsd(q.carrierCode, settings.checkedBagsPerPerson, settings.defaultBagUsd) * pax * idx.audPerUsd
        : 0;
      const opt: LegOption = {
        id: q.id,
        kind: 'flight',
        label: `${q.carrier}${q.flights ? ` · ${q.flights}` : ''}`,
        sub: [
          `${q.origin}→${q.dest}`,
          hhmm(q.dep) && (hhmm(q.arr) ? `${hhmm(q.dep)}–${hhmm(q.arr)}` : `dep. ${hhmm(q.dep)}`),
          q.stops === 0 ? 'nonstop' : `${q.stops} stop${q.stops > 1 ? 's' : ''}${q.via?.length ? ` via ${q.via.join(', ')}` : ''}`,
          fmtDuration(q.durationMin),
        ].filter(Boolean).join(' · '),
        baseAud: base,
        bagAud,
        totalAud: base + bagAud,
        provider: q.provider,
        fetchedAt: q.fetchedAt,
        indicative: q.indicative || INDICATIVE_PROVIDERS.has(q.provider),
        scaled,
        quote: q,
      };
      const k = `${pickKey(q)}|${opt.indicative}`;
      const prev = byFlight.get(k);
      if (!prev || prev.totalAud > opt.totalAud || (prev.totalAud === opt.totalAud && (prev.fetchedAt ?? '') < (opt.fetchedAt ?? ''))) byFlight.set(k, opt);
    }
  }
  return [...byFlight.values()].sort((a, b) => a.totalAud - b.totalAud);
}

function driveDistance(idx: QuoteIndex, from: Stop, to: Stop): { km: number; hours: number; provider: string; fetchedAt?: string } {
  const q = idx.drives.get(driveKey(from, to)) ?? idx.drives.get(driveKey(to, from));
  if (q) return { km: q.km, hours: q.hours, provider: q.provider, fetchedAt: q.fetchedAt };
  return { ...estimateDrive(from, to), provider: 'estimate' };
}

function fuelUsd(km: number, s: TripSettings): number {
  return (km / 100) * s.car.litresPer100km * (s.car.fuelUsdPerGallon / 3.785);
}

/** Oldest "last searched" time over all airport pairs of a leg (null if a pair was never searched). */
export function coverage(idx: QuoteIndex, from: Stop, to: Stop, date: string, pax: number): string | null {
  let oldest: string | null = null;
  for (const o of from.airports) for (const d of to.airports) {
    const t = idx.covered.get(`${o}|${d}|${date}|${pax}`);
    if (!t) return null;
    if (!oldest || t < oldest) oldest = t;
  }
  return oldest;
}

// ---------------------------------------------------------------- trip computation

export type LegStatus = 'ok' | 'missing' | 'stale' | 'indicative' | 'pick-gone' | 'manual';

export interface LegResult {
  index: number;
  key: string;
  from: Stop;
  to: Stop;
  settings: LegSettings;
  date: string;
  arriveDate: string;
  pax: number;
  options: LegOption[];
  chosen?: LegOption;
  costAud: number;
  status: LegStatus;
  /** Cheapest option in the other mode, for the fly-vs-drive comparison. */
  alternative?: { mode: 'fly' | 'drive'; totalAud: number; label: string };
  /** Car hire attributed to this leg (first leg of a drive chain): days and AUD. */
  carHire?: { days: number; aud: number; dropAud: number };
}

export interface StopResult {
  index: number;
  stop: Stop;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: string[];
  hotel?: { name: string; totalAud: number; perNightAud: number; approx: boolean; url?: string; provider: string; fetchedAt?: string; rating?: number; manual: boolean };
  hotelOptions: HotelQuote[];
  hotelAud: number;
  carAud: number;
}

export interface TripResult {
  legs: LegResult[];
  stops: StopResult[];
  totals: { flights: number; ground: number; hotels: number; car: number; total: number };
  perPerson: Array<{ id: string; name: string; aud: number }>;
  endDate: string;
  missing: number;
  stale: number;
  audPerUsd: number;
}

export function computeTrip(doc: TripDoc, idx: QuoteIndex, now = Date.now()): TripResult {
  const settings = settingsOf(doc);
  const fx = settings.fxAudPerUsd || idx.audPerUsd;
  idx = { ...idx, audPerUsd: fx };
  const { checkIn, checkOut } = schedule(doc);
  const legs: LegResult[] = [];

  for (let i = 0; i < doc.stops.length - 1; i++) {
    const from = doc.stops[i];
    const to = doc.stops[i + 1];
    const ls = legSettings(doc, i);
    const date = checkOut[i];
    const pax = Math.max(1, ls.travellers.length);
    const flights = from.airports.length && to.airports.length ? flightOptions(idx, from, to, date, pax, settings, ls.maxStops) : [];
    const dist = driveDistance(idx, from, to);
    const drive: LegOption = {
      id: `drive:${legKey(from, to)}`,
      kind: 'drive',
      label: 'Drive',
      sub: `${Math.round(dist.km)} km · ${fmtDuration(dist.hours * 60)}${dist.provider === 'estimate' ? ' (estimated distance)' : ''}`,
      baseAud: fuelUsd(dist.km, settings) * fx,
      bagAud: 0,
      totalAud: fuelUsd(dist.km, settings) * fx,
      provider: dist.provider,
      fetchedAt: dist.fetchedAt,
      indicative: dist.provider === 'estimate',
      scaled: false,
      km: dist.km,
      hours: dist.hours,
    };

    let options = ls.mode === 'fly' ? flights : [drive];
    let chosen: LegOption | undefined;
    let status: LegStatus = 'ok';
    if (ls.manualAud !== undefined && ls.manualAud !== null && !Number.isNaN(ls.manualAud)) {
      chosen = { id: 'manual', kind: 'manual', label: ls.manualLabel || 'Own price', sub: 'entered by hand', baseAud: ls.manualAud, bagAud: 0, totalAud: ls.manualAud, provider: 'manual', indicative: false, scaled: false };
      options = [chosen, ...options];
      status = 'manual';
    } else if (ls.mode === 'fly') {
      const want = ls.pick ? pickKey(ls.pick) : null;
      const matches = want ? flights.filter((o) => o.quote && pickKey(o.quote) === want) : [];
      const picked = matches.find((o) => !o.indicative) ?? matches[0];
      chosen = picked ?? flights.find((o) => !o.indicative) ?? flights[0];
      if (!chosen) status = 'missing';
      else if (ls.pick && !picked) status = 'pick-gone';
      else if (chosen.indicative) status = 'indicative';
      else {
        // "Old" means this route/date was not searched recently. An older fare from another source
        // (e.g. a self-transfer combination) may still be the cheapest after a fresh search; that is fine.
        const cov = coverage(idx, from, to, date, pax);
        if (!cov || ageHours(cov, now) > settings.ttlHours) status = 'stale';
      }
    } else {
      chosen = drive;
    }

    const drivable = dist.km < 2500 && airport(from.airports[0] ?? '')?.country === airport(to.airports[0] ?? '')?.country;
    const alternative = ls.mode === 'fly'
      ? drivable ? { mode: 'drive' as const, totalAud: drive.totalAud, label: drive.sub } : undefined
      : flights[0] ? { mode: 'fly' as const, totalAud: (flights.find((o) => !o.indicative) ?? flights[0]).totalAud, label: (flights.find((o) => !o.indicative) ?? flights[0]).label } : undefined;

    legs.push({
      index: i, key: legKey(from, to), from, to, settings: ls, date,
      arriveDate: checkIn[i + 1], pax, options, chosen, costAud: chosen?.totalAud ?? 0, status, alternative,
    });
  }

  const keepsCar = (s: Stop) => s.keepCar ?? s.nights <= 2;
  // Car hire for chains of consecutive drive legs: one rental from the first departure to the last arrival,
  // plus a one-way drop fee when the chain ends somewhere else. Attributed to the chain's first leg.
  for (let i = 0; i < legs.length; i++) {
    const continues = i > 0 && legs[i - 1].settings.mode === 'drive' && legs[i - 1].status !== 'manual' && keepsCar(legs[i].from);
    if (legs[i].settings.mode !== 'drive' || legs[i].status === 'manual' || continues) continue;
    let j = i;
    while (j + 1 < legs.length && legs[j + 1].settings.mode === 'drive' && legs[j + 1].status !== 'manual' && keepsCar(legs[j].to)) j++;
    const days = diffDays(legs[i].date, legs[j].arriveDate) + 1;
    const oneWay = placeKey(legs[i].from) !== placeKey(legs[j].to);
    const dropAud = oneWay ? settings.car.oneWayDropUsd * fx : 0;
    const aud = days * settings.car.perDayUsd * fx + dropAud;
    legs[i].carHire = { days, aud, dropAud };
    legs[i].costAud += aud;
  }

  const stops: StopResult[] = doc.stops.map((stop, i) => {
    const guests = (i > 0 ? legs[i - 1] : legs[0])?.settings.travellers ?? doc.travellers.map((t) => t.id);
    const nights = Math.max(0, stop.nights);
    const res: StopResult = { index: i, stop, checkIn: checkIn[i], checkOut: checkOut[i], nights, guests, hotelOptions: [], hotelAud: 0, carAud: 0 };
    res.carAud = (stop.carDays ?? 0) * settings.car.perDayUsd * fx;
    if (nights === 0) return res;
    const mode = stop.hotel?.mode ?? 'auto';
    if (mode === 'manual' && stop.hotel?.manualAud !== undefined) {
      res.hotel = { name: stop.hotel.label || 'Own booking', totalAud: stop.hotel.manualAud, perNightAud: stop.hotel.manualAud / nights, approx: false, url: stop.hotel.url, provider: 'manual', manual: true };
    } else if (mode === 'auto') {
      const all = (idx.hotels.get(placeKey(stop)) ?? []).filter((h) => (h.rating ?? 10) >= settings.minHotelRating);
      const exact = all.filter((h) => h.checkIn === checkIn[i] && h.nights === nights);
      let pool = exact;
      let approx = false;
      if (!pool.length) {
        // Same place, other dates/nights: use the nightly rate of the closest search (within 3 weeks).
        const near = all.filter((h) => Math.abs(diffDays(h.checkIn, checkIn[i])) <= 21);
        const best = near.sort((a, b) => Math.abs(diffDays(a.checkIn, checkIn[i])) - Math.abs(diffDays(b.checkIn, checkIn[i])))[0];
        pool = best ? near.filter((h) => h.checkIn === best.checkIn && h.nights === best.nights) : [];
        approx = pool.length > 0;
      }
      res.hotelOptions = [...pool].sort((a, b) => a.totalAud / a.nights - b.totalAud / b.nights);
      const h = res.hotelOptions[0];
      if (h) {
        const perNight = h.totalAud / h.nights;
        res.hotel = { name: h.name, totalAud: perNight * nights, perNightAud: perNight, approx, url: h.url, provider: h.provider, fetchedAt: h.fetchedAt, rating: h.rating, manual: false };
      }
    }
    res.hotelAud = settings.includeHotels || res.hotel?.manual ? res.hotel?.totalAud ?? 0 : 0;
    return res;
  });

  const totals = { flights: 0, ground: 0, hotels: 0, car: 0, total: 0 };
  const share = new Map(doc.travellers.map((t) => [t.id, 0]));
  const addShare = (ids: string[], aud: number) => {
    const valid = ids.filter((id) => share.has(id));
    if (!valid.length) return;
    for (const id of valid) share.set(id, share.get(id)! + aud / valid.length);
  };
  for (const l of legs) {
    const carHire = l.carHire?.aud ?? 0;
    if (l.chosen?.kind === 'flight' || (l.chosen?.kind === 'manual' && l.settings.mode === 'fly')) totals.flights += l.costAud;
    else { totals.ground += l.costAud - carHire; totals.car += carHire; }
    addShare(l.settings.travellers, l.costAud);
  }
  for (const s of stops) {
    totals.hotels += s.hotelAud;
    totals.car += s.carAud;
    addShare(s.guests, s.hotelAud + s.carAud);
  }
  totals.total = totals.flights + totals.ground + totals.hotels + totals.car;

  return {
    legs, stops, totals,
    perPerson: doc.travellers.map((t) => ({ id: t.id, name: t.name, aud: share.get(t.id) ?? 0 })),
    endDate: checkIn[checkIn.length - 1],
    missing: legs.filter((l) => l.status === 'missing').length,
    stale: legs.filter((l) => l.status === 'stale').length,
    audPerUsd: fx,
  };
}

// ---------------------------------------------------------------- date optimiser

export interface DateSuggestion {
  /** Departure shift per leg, in days. */
  shifts: number[];
  saving: number;
  baseline: number;
  optimised: number;
  startDate: string;
  nights: number[];
  /** Per leg: cost (AUD) by shift, null when no price is known for that date. */
  grid: Array<Array<{ shift: number; date: string; aud: number | null }>>;
}

/**
 * Moves departures within each leg's ±flexDays to minimise flights + hotel nights, keeping every
 * stop at or above its minimum nights and locked stops on their dates. Dynamic programming over
 * legs with the previous leg's shift as state, so it is exact and instant.
 */
export function optimiseDates(doc: TripDoc, idx: QuoteIndex, result: TripResult): DateSuggestion | null {
  const settings = settingsOf(doc);
  const L = result.legs.length;
  if (!L || result.legs.every((l) => !l.settings.flexDays)) return null;
  const fx = result.audPerUsd;
  const idxFx = { ...idx, audPerUsd: fx };

  const legCost = (i: number, shift: number): number | null => {
    const l = result.legs[i];
    if (shift === 0) return l.costAud - (l.carHire?.aud ?? 0);
    if (l.status === 'manual' || l.settings.mode === 'drive') return l.costAud - (l.carHire?.aud ?? 0);
    const opts = flightOptions(idxFx, l.from, l.to, addDays(l.date, shift), l.pax, settings, l.settings.maxStops);
    const best = opts.find((o) => !o.indicative) ?? opts[0];
    return best ? best.totalAud : null;
  };
  // Hotel nights count even when hotels are left out of the total, so longer stays are never "free".
  const perNight = (j: number) => result.stops[j].hotel?.perNightAud ?? 0;

  const ranges = result.legs.map((l) => {
    const f = Math.max(0, Math.min(7, l.settings.flexDays || 0));
    return Array.from({ length: 2 * f + 1 }, (_, k) => k - f);
  });
  const grid = result.legs.map((l, i) => ranges[i].map((s) => ({ shift: s, date: addDays(l.date, s), aud: legCost(i, s) })));

  // best[i].get(s) = min cost of legs 0..i and stops 1..i with leg i shifted by s.
  type Cell = { cost: number; prev: number };
  const best: Array<Map<number, Cell>> = [];
  for (let i = 0; i < L; i++) {
    const row = new Map<number, Cell>();
    for (const g of grid[i]) {
      if (g.aud === null) continue;
      const s = g.shift;
      if (i === 0) {
        const stop0 = doc.stops[0];
        if (stop0.locked && s !== 0) continue;
        row.set(s, { cost: g.aud, prev: 0 });
        continue;
      }
      const stop = doc.stops[i];
      const minN = stop.minNights ?? settings.minNights;
      let bestCell: Cell | undefined;
      for (const [ps, cell] of best[i - 1]) {
        const nights = stop.nights + s - ps;
        if (stop.locked && (s !== 0 || ps !== 0)) continue;
        if (stop.nights > 0 && nights < minN) continue;
        if (stop.nights === 0 && nights !== 0) continue; // transit / home stops stay at 0 nights
        const c = cell.cost + g.aud + perNight(i) * nights;
        if (!bestCell || c < bestCell.cost) bestCell = { cost: c, prev: ps };
      }
      if (bestCell) row.set(s, bestCell);
    }
    best.push(row);
  }
  const last = best[L - 1];
  if (!last?.size) return null;
  let endShift = 0;
  let endCost = Infinity;
  for (const [s, c] of last) if (c.cost < endCost || (c.cost === endCost && Math.abs(s) < Math.abs(endShift))) { endCost = c.cost; endShift = s; }
  const shifts = new Array<number>(L).fill(0);
  shifts[L - 1] = endShift;
  for (let i = L - 1; i > 0; i--) shifts[i - 1] = best[i].get(shifts[i])!.prev;

  let baseline = 0;
  for (let i = 0; i < L; i++) baseline += grid[i].find((g) => g.shift === 0)?.aud ?? 0;
  for (let j = 1; j < L; j++) baseline += perNight(j) * doc.stops[j].nights;

  const nights = doc.stops.map((s, j) => (j === 0 || j === doc.stops.length - 1 ? s.nights : s.nights + shifts[j] - shifts[j - 1]));
  return {
    shifts, baseline, optimised: endCost, saving: Math.max(0, baseline - endCost),
    startDate: addDays(doc.startDate, shifts[0]), nights, grid,
  };
}

/** Applies a date suggestion to the document (start date + nights). */
export function applyDates(doc: TripDoc, s: DateSuggestion): TripDoc {
  return { ...doc, startDate: s.startDate, stops: doc.stops.map((st, i) => ({ ...st, nights: s.nights[i] })) };
}

// ---------------------------------------------------------------- what to search

export interface NeededSearch {
  job: SearchJob;
  reason: 'missing' | 'stale';
  /** Lower = more important. */
  priority: number;
  label: string;
}

/**
 * The searches that would bring this trip up to date: flights for every fly leg (its date, and ±flex
 * dates when `withFlex`), hotels for every auto-hotel stop, and road distances. Fresh results are skipped.
 */
export function neededSearches(doc: TripDoc, idx: QuoteIndex, result: TripResult, opts: { withFlex?: boolean; now?: number } = {}): NeededSearch[] {
  const settings = settingsOf(doc);
  const now = opts.now ?? Date.now();
  const out: NeededSearch[] = [];
  const seen = new Set<string>();
  for (const l of result.legs) {
    if (l.settings.mode === 'drive' || l.status === 'manual') {
      const key = driveKey(l.from, l.to);
      if (l.settings.mode === 'drive' && !idx.drives.has(key) && !idx.drives.has(driveKey(l.to, l.from)) && !seen.has(key)) {
        seen.add(key);
        out.push({ job: { kind: 'drive', key, from: { lat: l.from.lat, lon: l.from.lon }, to: { lat: l.to.lat, lon: l.to.lon } }, reason: 'missing', priority: 0, label: `Road distance ${l.from.name} → ${l.to.name}` });
      }
      continue;
    }
    if (!l.from.airports.length || !l.to.airports.length) continue;
    const f = opts.withFlex ? Math.max(0, Math.min(7, l.settings.flexDays)) : 0;
    for (let s = -f; s <= f; s++) {
      const date = addDays(l.date, s);
      const oldest = coverage(idx, l.from, l.to, date, l.pax);
      const missing = oldest === null;
      if (!missing && ageHours(oldest!, now) <= settings.ttlHours) continue;
      const key = `${l.from.airports.join(',')}|${l.to.airports.join(',')}|${date}|${l.pax}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        job: { kind: 'flight', origins: [...l.from.airports], dests: [...l.to.airports], date, pax: l.pax, maxStops: l.settings.maxStops, bags: settings.checkedBagsPerPerson },
        reason: missing ? 'missing' : 'stale',
        priority: (missing ? 0 : 10) + Math.abs(s) * 2,
        label: `${l.from.airports.join('/')} → ${l.to.airports.join('/')} ${date} · ${l.pax} pax`,
      });
    }
  }
  if (settings.includeHotels) {
    for (const s of result.stops) {
      if (!s.nights || (s.stop.hotel?.mode ?? 'auto') !== 'auto') continue;
      const pk = placeKey(s.stop);
      const t = idx.hotelCovered.get(`${pk}|${s.checkIn}|${s.nights}`);
      if (t && ageHours(t, now) <= settings.ttlHours * 7) continue;
      out.push({
        job: { kind: 'hotel', placeKey: pk, name: s.stop.name, lat: s.stop.lat, lon: s.stop.lon, checkIn: s.checkIn, nights: s.nights, guests: Math.max(1, s.guests.length) },
        reason: t ? 'stale' : 'missing',
        priority: (t ? 12 : 3) + (s.hotel ? 4 : 0),
        label: `Hotels ${s.stop.name} ${s.checkIn} · ${s.nights} nights`,
      });
    }
  }
  return out.sort((a, b) => a.priority - b.priority);
}
