import type { SearchJob } from '@/lib/types';

export type FlightJob = Extract<SearchJob, { kind: 'flight' }>;
export type HotelJob = Extract<SearchJob, { kind: 'hotel' }>;

/** A fare as a provider returns it (price in the provider's currency, total for job.pax unless pax says otherwise). */
export interface RawFlight {
  origin: string;
  dest: string;
  price: number;
  currency: string;
  /** Passengers the price is for (defaults to job.pax). */
  pax?: number;
  bagsIncluded?: boolean;
  carrier: string;
  carrierCode?: string;
  flights?: string;
  stops: number;
  durationMin?: number;
  dep?: string;
  arr?: string;
  via?: string[];
  url?: string;
}

export interface RawHotel {
  name: string;
  total: number;
  currency: string;
  /** 0-10 */
  rating?: number;
  reviews?: number;
  lat?: number;
  lon?: number;
  url?: string;
}

export interface ProviderResult<T> {
  items: T[];
  /** HTTP requests actually made (counted against the monthly quota). */
  calls: number;
  meta?: Record<string, unknown>;
}

export interface Provider {
  id: string;
  label: string;
  kinds: Array<'flight' | 'hotel'>;
  /** Live fares (true) or cached / indicative prices (false). */
  live: boolean;
  note: string;
  enabled(): boolean;
  monthlyLimit(): number;
  /** Requests a job will cost, for the quota check before running it. */
  cost(job: FlightJob | HotelJob): number;
  searchFlights?(job: FlightJob): Promise<ProviderResult<RawFlight>>;
  searchHotels?(job: HotelJob): Promise<ProviderResult<RawHotel>>;
}

export function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export async function getJson<T>(url: string, init: RequestInit = {}, timeoutMs = 30000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

/** "2027-04-18 06:05" → "2027-04-18T06:05" */
export const isoLocal = (s?: string) => (s ? s.replace(' ', 'T').slice(0, 16) : undefined);

/** Airport pairs of a job, capped (each pair is one request for per-pair APIs). */
export function pairs(job: FlightJob, max = 4): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const o of job.origins) for (const d of job.dests) if (o !== d) out.push([o, d]);
  return out.slice(0, max);
}
