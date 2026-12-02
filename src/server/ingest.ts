// Stores prices found elsewhere (scripts, other tools, the market simulator). Same tables as live
// searches, so they show up in the options and in the price history.
import { placeKey } from '@/lib/geo';
import { toAud } from './fx';
import { saveSearch, type NewFlight, type NewHotel } from './repo';

export interface IngestFlight {
  price: number;
  currency?: string;
  carrier: string;
  carrierCode?: string;
  flights?: string;
  stops?: number;
  dep?: string;
  arr?: string;
  durationMin?: number;
  via?: string[];
  url?: string;
  bagsIncluded?: boolean;
}

export interface IngestHotel {
  name: string;
  total: number;
  currency?: string;
  rating?: number;
  reviews?: number;
  url?: string;
  lat?: number;
  lon?: number;
}

export type IngestSearch =
  | { kind: 'flight'; provider: string; origin: string; dest: string; date: string; pax: number; bagsIncluded?: boolean; fetchedAt?: string; ref?: string; indicative?: boolean; note?: string; results: IngestFlight[] }
  | { kind: 'hotel'; provider: string; name: string; lat: number; lon: number; checkIn: string; nights: number; guests: number; fetchedAt?: string; ref?: string; note?: string; results: IngestHotel[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateIngest(s: IngestSearch): string | null {
  if (!s || typeof s !== 'object') return 'not an object';
  if (!s.provider || !Array.isArray(s.results)) return 'provider and results[] are required';
  if (s.kind === 'flight') {
    if (!/^[A-Z]{3}$/.test(s.origin) || !/^[A-Z]{3}$/.test(s.dest) || !DATE.test(s.date) || !(s.pax > 0)) return 'flight needs origin, dest (IATA), date (YYYY-MM-DD), pax';
    if (s.results.some((r) => !(r.price > 0) || !r.carrier)) return 'each flight result needs price > 0 and carrier';
  } else if (s.kind === 'hotel') {
    if (!s.name || !Number.isFinite(s.lat) || !Number.isFinite(s.lon) || !DATE.test(s.checkIn) || !(s.nights > 0) || !(s.guests > 0)) return 'hotel needs name, lat, lon, checkIn, nights, guests';
    if (s.results.some((r) => !(r.total > 0) || !r.name)) return 'each hotel result needs name and total > 0';
  } else return 'kind must be flight or hotel';
  return null;
}

/** Stores one search; returns false when its `ref` was already stored. */
export async function ingestSearch(s: IngestSearch): Promise<boolean> {
  const fetchedAt = s.fetchedAt ? new Date(s.fetchedAt.length === 10 ? `${s.fetchedAt}T00:00:00Z` : s.fetchedAt).toISOString() : undefined;
  if (s.kind === 'flight') {
    const flights: NewFlight[] = [];
    for (const r of s.results) {
      const currency = (r.currency ?? 'AUD').toUpperCase();
      flights.push({
        provider: s.provider, origin: s.origin, dest: s.dest, date: s.date, pax: s.pax, price: r.price, currency,
        priceAud: Math.round((await toAud(r.price, currency)) * 100) / 100, bagsIncluded: r.bagsIncluded ?? s.bagsIncluded ?? false,
        carrier: r.carrier, carrierCode: r.carrierCode, flights: r.flights, stops: r.stops ?? 0, durationMin: r.durationMin,
        dep: r.dep, arr: r.arr, via: r.via, url: r.url, indicative: !!s.indicative,
      });
    }
    const saved = await saveSearch({
      provider: s.provider, kind: 'flight', origins: [s.origin], dests: [s.dest], date: s.date, pax: s.pax, fetchedAt,
      status: 'ok', sourceRef: s.ref, meta: s.note ? { note: s.note } : null,
    }, flights);
    return !!saved;
  }
  const pk = placeKey(s);
  const hotels: NewHotel[] = [];
  for (const r of s.results) {
    const currency = (r.currency ?? 'AUD').toUpperCase();
    hotels.push({
      provider: s.provider, placeKey: pk, placeName: s.name, checkIn: s.checkIn, nights: s.nights, guests: s.guests, name: r.name,
      totalAud: Math.round((await toAud(r.total, currency)) * 100) / 100, rating: r.rating, reviews: r.reviews, url: r.url, lat: r.lat, lon: r.lon,
    });
  }
  const saved = await saveSearch({
    provider: s.provider, kind: 'hotel', placeKey: pk, date: s.checkIn, nights: s.nights, pax: s.guests, fetchedAt, status: 'ok',
    sourceRef: s.ref, meta: s.note ? { note: s.note } : null,
  }, [], hotels);
  return !!saved;
}
