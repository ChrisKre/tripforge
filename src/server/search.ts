// Runs search jobs against the enabled providers, within each provider's monthly quota, converts
// prices to AUD and stores every result (the database keeps the full price history).
import { driveKey } from '@/lib/geo';
import type { FlightQuote, HotelQuote, ProviderInfo, SearchJob, SearchRecord } from '@/lib/types';
import { nowIso } from './db';
import { toAud } from './fx';
import { PROVIDERS } from './providers';
import { routeDrive } from './providers/osrm';
import type { FlightJob, HotelJob, Provider } from './providers/types';
import { addUsage, saveDrive, saveSearch, usageThisMonth, type NewFlight, type NewHotel } from './repo';

export type SearchEvent =
  | { type: 'result'; job: SearchJob; provider: string; search: SearchRecord; flights: FlightQuote[]; hotels: HotelQuote[] }
  | { type: 'drive'; job: SearchJob; key: string; km: number; hours: number; provider: string; fetchedAt: string }
  | { type: 'skipped'; job: SearchJob; provider: string; reason: string }
  | { type: 'error'; job: SearchJob; provider: string; error: string };

export async function providerInfo(): Promise<ProviderInfo[]> {
  const usage = await usageThisMonth();
  return PROVIDERS.filter((p) => p.id !== 'mock' || p.enabled()).map((p) => ({
    id: p.id, label: p.label, kinds: p.kinds, enabled: p.enabled(), live: p.live,
    monthlyLimit: p.monthlyLimit(), usedThisMonth: usage[p.id] ?? 0, note: p.note,
  }));
}

/** In-process reservation so parallel jobs do not overshoot a quota between read and write. */
const reserved = new Map<string, number>();

async function reserve(p: Provider, calls: number): Promise<boolean> {
  const used = (await usageThisMonth())[p.id] ?? 0;
  const pending = reserved.get(p.id) ?? 0;
  if (used + pending + calls > p.monthlyLimit()) return false;
  reserved.set(p.id, pending + calls);
  return true;
}

function release(p: Provider, calls: number) {
  reserved.set(p.id, Math.max(0, (reserved.get(p.id) ?? 0) - calls));
}

async function runFlight(job: FlightJob, p: Provider): Promise<SearchEvent> {
  const estimate = p.cost(job);
  if (!(await reserve(p, estimate))) return { type: 'skipped', job, provider: p.id, reason: `monthly limit of ${p.monthlyLimit()} reached` };
  let calls = estimate;
  try {
    const res = await p.searchFlights!(job);
    calls = res.calls;
    const flights: NewFlight[] = [];
    for (const f of res.items) {
      const priceAud = await toAud(f.price, f.currency);
      flights.push({
        provider: p.id, origin: f.origin, dest: f.dest, date: job.date, pax: f.pax ?? job.pax, price: f.price, currency: f.currency,
        priceAud: Math.round(priceAud * 100) / 100, bagsIncluded: !!f.bagsIncluded, carrier: f.carrier, carrierCode: f.carrierCode,
        flights: f.flights, stops: f.stops, durationMin: f.durationMin, dep: f.dep, arr: f.arr, via: f.via, url: f.url,
        indicative: !p.live,
      });
    }
    const saved = await saveSearch({
      provider: p.id, kind: 'flight', origins: job.origins, dests: job.dests, date: job.date, pax: job.pax, status: 'ok', meta: res.meta,
    }, flights);
    return { type: 'result', job, provider: p.id, search: saved!.search, flights: saved!.flights, hotels: [] };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await saveSearch({ provider: p.id, kind: 'flight', origins: job.origins, dests: job.dests, date: job.date, pax: job.pax, status: 'error', error });
    return { type: 'error', job, provider: p.id, error };
  } finally {
    await addUsage(p.id, calls);
    release(p, estimate);
  }
}

async function runHotel(job: HotelJob, p: Provider): Promise<SearchEvent> {
  if (!(await reserve(p, 1))) return { type: 'skipped', job, provider: p.id, reason: `monthly limit of ${p.monthlyLimit()} reached` };
  try {
    const res = await p.searchHotels!(job);
    const hotels: NewHotel[] = [];
    for (const h of res.items) {
      hotels.push({
        provider: p.id, placeKey: job.placeKey, placeName: job.name, checkIn: job.checkIn, nights: job.nights, guests: job.guests,
        name: h.name, totalAud: Math.round((await toAud(h.total, h.currency)) * 100) / 100, rating: h.rating, reviews: h.reviews,
        url: h.url, lat: h.lat, lon: h.lon,
      });
    }
    const saved = await saveSearch({ provider: p.id, kind: 'hotel', placeKey: job.placeKey, date: job.checkIn, nights: job.nights, pax: job.guests, status: 'ok' }, [], hotels);
    return { type: 'result', job, provider: p.id, search: saved!.search, flights: [], hotels: saved!.hotels };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await saveSearch({ provider: p.id, kind: 'hotel', placeKey: job.placeKey, date: job.checkIn, nights: job.nights, pax: job.guests, status: 'error', error });
    return { type: 'error', job, provider: p.id, error };
  } finally {
    await addUsage(p.id, 1);
    release(p, 1);
  }
}

/**
 * Runs one job on every enabled provider that supports it (or only `providerIds`).
 * Yields one event per provider as soon as it finishes.
 */
export async function* runJob(job: SearchJob, providerIds?: string[]): AsyncGenerator<SearchEvent> {
  if (job.kind === 'drive') {
    const r = await routeDrive(job.from, job.to);
    const fetchedAt = nowIso();
    const key = job.key || driveKey(job.from, job.to);
    await saveDrive({ key, km: r.km, hours: r.hours, provider: r.provider, fetchedAt });
    yield { type: 'drive', job, key, km: r.km, hours: r.hours, provider: r.provider, fetchedAt };
    return;
  }
  const providers = PROVIDERS.filter((p) => p.enabled() && p.kinds.includes(job.kind) && (!providerIds?.length || providerIds.includes(p.id)));
  if (!providers.length) {
    yield { type: 'skipped', job, provider: '-', reason: `no ${job.kind} provider configured (set SERPAPI_KEY / DUFFEL_TOKEN / TRAVELPAYOUTS_TOKEN)` };
    return;
  }
  const pending = new Map<Provider, Promise<SearchEvent>>();
  for (const p of providers) pending.set(p, job.kind === 'flight' ? runFlight(job, p) : runHotel(job, p));
  while (pending.size) {
    const [p, ev] = await Promise.race([...pending].map(([p, pr]) => pr.then((ev) => [p, ev] as const)));
    pending.delete(p);
    yield ev;
  }
}

/** Runs many jobs with limited concurrency, yielding events as they arrive. */
export async function* runJobs(jobs: SearchJob[], providerIds?: string[], concurrency = 3): AsyncGenerator<SearchEvent> {
  const queue = [...jobs];
  const buffer: SearchEvent[] = [];
  let active = 0;
  let wake: (() => void) | null = null;
  const notify = () => { wake?.(); wake = null; };
  const worker = async () => {
    while (queue.length) {
      const job = queue.shift()!;
      for await (const ev of runJob(job, providerIds)) { buffer.push(ev); notify(); }
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, jobs.length) }, () => {
    active++;
    return worker().catch((e) => { buffer.push({ type: 'error', job: jobs[0], provider: '-', error: String(e) }); }).finally(() => { active--; notify(); });
  });
  while (active > 0 || buffer.length) {
    if (buffer.length) { yield buffer.shift()!; continue; }
    await new Promise<void>((r) => { wake = r; });
  }
  await Promise.all(workers);
}
