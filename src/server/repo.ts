// Data access: trips, quotes, searches, usage. All SQL lives here.
import { addDays } from '@/lib/dates';
import { driveKey, placeKey } from '@/lib/geo';
import { legSettings, schedule } from '@/lib/engine';
import type { DriveQuote, FlightQuote, HotelQuote, QuoteBundle, SearchRecord, Trip, TripDoc } from '@/lib/types';
import { getDb, newId, nowIso, type Db } from './db';
import { getFx } from './fx';

// ---------------------------------------------------------------- trips

type TripRow = { id: string; name: string; is_primary: boolean; doc: TripDoc | string; updated_at: string };
const toTrip = (r: TripRow): Trip => ({
  id: r.id, name: r.name, primary: r.is_primary, updatedAt: r.updated_at,
  doc: typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc,
});

export async function listTrips(): Promise<Array<Omit<Trip, 'doc'> & { stops: number; startDate: string }>> {
  const db = await getDb();
  const rows = await db.query<TripRow>('select id, name, is_primary, doc, updated_at from trips order by is_primary desc, updated_at desc');
  return rows.map(toTrip).map((t) => ({ id: t.id, name: t.name, primary: t.primary, updatedAt: t.updatedAt, stops: t.doc.stops.length, startDate: t.doc.startDate }));
}

export async function getTrip(id: string): Promise<Trip | null> {
  const db = await getDb();
  const [row] = await db.query<TripRow>('select id, name, is_primary, doc, updated_at from trips where id = $1', [id]);
  return row ? toTrip(row) : null;
}

export async function getPrimaryTrip(): Promise<Trip | null> {
  const db = await getDb();
  const [row] = await db.query<TripRow>('select id, name, is_primary, doc, updated_at from trips order by is_primary desc, updated_at desc limit 1');
  return row ? toTrip(row) : null;
}

export async function createTrip(name: string, doc: TripDoc, opts: { id?: string; primary?: boolean } = {}): Promise<Trip> {
  const db = await getDb();
  const id = opts.id ?? newId('trip');
  const now = nowIso();
  const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from trips');
  await db.query(
    'insert into trips (id, name, is_primary, doc, created_at, updated_at) values ($1, $2, $3, $4::jsonb, $5, $5)',
    [id, name, opts.primary ?? n === 0, JSON.stringify(doc), now],
  );
  return (await getTrip(id))!;
}

export async function updateTrip(id: string, patch: { name?: string; doc?: TripDoc; primary?: boolean }): Promise<Trip | null> {
  const db = await getDb();
  if (patch.primary) await db.query('update trips set is_primary = false where id <> $1', [id]);
  await db.query(
    `update trips set
       name = coalesce($2, name),
       doc = coalesce($3::jsonb, doc),
       is_primary = coalesce($4, is_primary),
       updated_at = $5
     where id = $1`,
    [id, patch.name ?? null, patch.doc ? JSON.stringify(patch.doc) : null, patch.primary ?? null, nowIso()],
  );
  return getTrip(id);
}

export async function deleteTrip(id: string): Promise<void> {
  const db = await getDb();
  await db.query('delete from trips where id = $1', [id]);
}

// ---------------------------------------------------------------- quotes

type FlightRow = {
  id: string; search_id: string; provider: string; origin: string; dest: string; date: string; pax: number;
  price_aud: number; bags_included: boolean; carrier: string; carrier_code: string | null; flights: string | null;
  stops: number; duration_min: number | null; dep: string | null; arr: string | null; via: string | null;
  url: string | null; indicative: boolean; fetched_at: string;
};
const toFlight = (r: FlightRow): FlightQuote => ({
  id: r.id, searchId: r.search_id, provider: r.provider, origin: r.origin, dest: r.dest, date: r.date, pax: r.pax,
  priceAud: Number(r.price_aud), bagsIncluded: r.bags_included, carrier: r.carrier, carrierCode: r.carrier_code ?? undefined,
  flights: r.flights ?? undefined, stops: r.stops, durationMin: r.duration_min ?? undefined, dep: r.dep ?? undefined,
  arr: r.arr ?? undefined, via: r.via ? r.via.split(',') : undefined, url: r.url ?? undefined, indicative: r.indicative,
  fetchedAt: r.fetched_at,
});

type HotelRow = {
  id: string; search_id: string; provider: string; place_key: string; place_name: string; check_in: string; nights: number;
  guests: number; name: string; total_aud: number; rating: number | null; reviews: number | null; url: string | null; fetched_at: string;
};
const toHotel = (r: HotelRow): HotelQuote => ({
  id: r.id, searchId: r.search_id, provider: r.provider, placeKey: r.place_key, placeName: r.place_name, checkIn: r.check_in,
  nights: r.nights, guests: r.guests, name: r.name, totalAud: Number(r.total_aud), rating: r.rating ?? undefined,
  reviews: r.reviews ?? undefined, url: r.url ?? undefined, fetchedAt: r.fetched_at,
});

type SearchRow = {
  id: string; provider: string; kind: SearchRecord['kind']; origins: string | null; dests: string | null; date: string | null;
  pax: number | null; place_key: string | null; nights: number | null; fetched_at: string; status: SearchRecord['status'];
  result_count: number; meta: Record<string, unknown> | string | null; error: string | null;
};
const toSearch = (r: SearchRow): SearchRecord => ({
  id: r.id, provider: r.provider, kind: r.kind, origins: r.origins?.split(',') ?? undefined, dests: r.dests?.split(',') ?? undefined,
  date: r.date ?? undefined, pax: r.pax ?? undefined, placeKey: r.place_key ?? undefined, nights: r.nights ?? undefined,
  fetchedAt: r.fetched_at, status: r.status, resultCount: r.result_count,
  meta: typeof r.meta === 'string' ? JSON.parse(r.meta) : r.meta, error: r.error,
});

/** Everything the engine needs to price a trip: quotes for its airports in its date window (±7 days). */
export async function loadBundle(doc: TripDoc): Promise<QuoteBundle> {
  const db = await getDb();
  const airports = [...new Set(doc.stops.flatMap((s) => s.airports))];
  const { checkIn } = schedule(doc);
  const from = addDays(doc.startDate, -8);
  const to = addDays(checkIn[checkIn.length - 1] ?? doc.startDate, 8);
  const places = doc.stops.map((s) => placeKey(s));
  const driveKeys = doc.stops.slice(1).flatMap((s, i) => {
    const a = doc.stops[i];
    return legSettings(doc, i).mode === 'drive' ? [driveKey(a, s), driveKey(s, a)] : [];
  });

  const [flights, hotels, drives, searches, fx] = await Promise.all([
    airports.length
      ? db.query<FlightRow>(
        `select * from flight_quotes
          where origin = any(string_to_array($1, ',')) and dest = any(string_to_array($1, ',')) and date between $2 and $3
          order by fetched_at desc limit 20000`, [airports.join(','), from, to])
      : Promise.resolve([]),
    db.query<HotelRow>("select * from hotel_quotes where place_key = any(string_to_array($1, '|')) order by fetched_at desc limit 5000", [places.join('|')]),
    driveKeys.length ? db.query<DriveQuote & { fetched_at: string }>("select key, km, hours, provider, fetched_at from drive_quotes where key = any(string_to_array($1, '|'))", [driveKeys.join('|')]) : Promise.resolve([]),
    db.query<SearchRow>(
      `select * from searches
        where (kind = 'flight' and date between $1 and $2) or (kind = 'hotel' and place_key = any(string_to_array($3, '|')))
        order by fetched_at desc limit 5000`, [from, to, places.join('|')]),
    getFx(),
  ]);

  return {
    flights: flights.map(toFlight),
    hotels: hotels.map(toHotel),
    drives: drives.map((d) => ({ key: d.key, km: Number(d.km), hours: Number(d.hours), provider: d.provider, fetchedAt: d.fetched_at })),
    searches: searches.map(toSearch),
    fx,
  };
}

export interface NewSearch {
  provider: string;
  kind: SearchRecord['kind'];
  origins?: string[];
  dests?: string[];
  date?: string;
  pax?: number;
  placeKey?: string;
  nights?: number;
  fetchedAt?: string;
  status: SearchRecord['status'];
  meta?: Record<string, unknown> | null;
  error?: string | null;
  sourceRef?: string;
}

export type NewFlight = Omit<FlightQuote, 'id' | 'searchId' | 'fetchedAt'> & { price: number; currency: string };
export type NewHotel = Omit<HotelQuote, 'id' | 'searchId' | 'fetchedAt'> & { lat?: number; lon?: number };

/** Stores one search with its results. Returns null when `sourceRef` was already imported. */
export async function saveSearch(s: NewSearch, flights: NewFlight[] = [], hotels: NewHotel[] = [], dbIn?: Db): Promise<{ search: SearchRecord; flights: FlightQuote[]; hotels: HotelQuote[] } | null> {
  const db = dbIn ?? (await getDb());
  if (s.sourceRef) {
    const [dup] = await db.query('select id from searches where source_ref = $1', [s.sourceRef]);
    if (dup) return null;
  }
  const id = newId('s');
  const fetchedAt = s.fetchedAt ?? nowIso();
  const count = flights.length + hotels.length;
  await db.query(
    `insert into searches (id, provider, kind, origins, dests, date, pax, place_key, nights, fetched_at, status, result_count, meta, error, source_ref)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)`,
    [id, s.provider, s.kind, s.origins?.join(',') ?? null, s.dests?.join(',') ?? null, s.date ?? null, s.pax ?? null,
      s.placeKey ?? null, s.nights ?? null, fetchedAt, s.status === 'ok' && !count ? 'empty' : s.status, count,
      s.meta ? JSON.stringify(s.meta) : null, s.error ?? null, s.sourceRef ?? null],
  );

  const savedFlights: FlightQuote[] = flights.map((f, i) => ({ ...f, id: `${id}_f${i}`, searchId: id, fetchedAt }));
  for (let i = 0; i < savedFlights.length; i += 50) {
    const chunk = savedFlights.slice(i, i + 50);
    const params: unknown[] = [];
    const values = chunk.map((f, j) => {
      const src = flights[i + j];
      const row = [f.id, id, f.provider, f.origin, f.dest, f.date, f.pax, src.price, src.currency, f.priceAud, f.bagsIncluded,
        f.carrier, f.carrierCode ?? null, f.flights ?? null, f.stops, f.durationMin ?? null, f.dep ?? null, f.arr ?? null,
        f.via?.join(',') ?? null, f.url ?? null, f.indicative, fetchedAt];
      params.push(...row);
      return `(${row.map((_, k) => `$${params.length - row.length + k + 1}`).join(',')})`;
    });
    await db.query(
      `insert into flight_quotes (id, search_id, provider, origin, dest, date, pax, price, currency, price_aud, bags_included,
        carrier, carrier_code, flights, stops, duration_min, dep, arr, via, url, indicative, fetched_at) values ${values.join(',')}`,
      params,
    );
  }

  const savedHotels: HotelQuote[] = hotels.map((h, i) => ({ ...h, id: `${id}_h${i}`, searchId: id, fetchedAt }));
  for (let i = 0; i < savedHotels.length; i += 50) {
    const chunk = savedHotels.slice(i, i + 50);
    const params: unknown[] = [];
    const values = chunk.map((h, j) => {
      const src = hotels[i + j];
      const row = [h.id, id, h.provider, h.placeKey, h.placeName, h.checkIn, h.nights, h.guests, h.name, h.totalAud,
        h.rating ?? null, h.reviews ?? null, src.lat ?? null, src.lon ?? null, h.url ?? null, fetchedAt];
      params.push(...row);
      return `(${row.map((_, k) => `$${params.length - row.length + k + 1}`).join(',')})`;
    });
    await db.query(
      `insert into hotel_quotes (id, search_id, provider, place_key, place_name, check_in, nights, guests, name, total_aud,
        rating, reviews, lat, lon, url, fetched_at) values ${values.join(',')}`,
      params,
    );
  }

  const [row] = await db.query<SearchRow>('select * from searches where id = $1', [id]);
  return { search: toSearch(row), flights: savedFlights, hotels: savedHotels };
}

export async function saveDrive(d: DriveQuote): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into drive_quotes (key, km, hours, provider, fetched_at) values ($1,$2,$3,$4,$5)
     on conflict (key) do update set km = excluded.km, hours = excluded.hours, provider = excluded.provider, fetched_at = excluded.fetched_at`,
    [d.key, d.km, d.hours, d.provider, d.fetchedAt],
  );
}

// ---------------------------------------------------------------- history

export interface HistoryPoint {
  fetchedAt: string;
  provider: string;
  minAud: number;
  pax: number;
}

/** Cheapest fare per search over time for a route/date (all pairs of the given airports). */
export async function flightHistory(origins: string[], dests: string[], date: string): Promise<HistoryPoint[]> {
  const db = await getDb();
  const rows = await db.query<{ fetched_at: string; provider: string; min_aud: number; pax: number }>(
    `select fetched_at, provider, min(price_aud) as min_aud, max(pax) as pax
       from flight_quotes
      where origin = any(string_to_array($1, ',')) and dest = any(string_to_array($2, ',')) and date = $3
      group by search_id, fetched_at, provider
      order by fetched_at`, [origins.join(','), dests.join(','), date]);
  return rows.map((r) => ({ fetchedAt: r.fetched_at, provider: r.provider, minAud: Number(r.min_aud), pax: Number(r.pax) }));
}

// ---------------------------------------------------------------- provider usage

export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

export async function usageThisMonth(): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.query<{ provider: string; calls: number }>('select provider, calls from provider_usage where month = $1', [monthKey()]);
  return Object.fromEntries(rows.map((r) => [r.provider, Number(r.calls)]));
}

export async function addUsage(provider: string, calls: number): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into provider_usage (provider, month, calls) values ($1, $2, $3)
     on conflict (provider, month) do update set calls = provider_usage.calls + excluded.calls`,
    [provider, monthKey(), calls],
  );
}
