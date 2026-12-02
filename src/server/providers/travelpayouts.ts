// Travelpayouts / Aviasales Data API: cached prices from other users' searches (2-7 days old), free.
// Indicative only (per person, may be gone): good for spotting cheap dates, never auto-picked over live fares.
// Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163 (v3 prices_for_dates)
import { envInt, getJson, pairs, type FlightJob, type Provider, type RawFlight } from './types';

export interface TpResponse {
  success: boolean;
  error?: string;
  currency?: string;
  data: Array<{
    origin_airport?: string; destination_airport?: string; origin: string; destination: string; price: number;
    airline: string; flight_number?: string | number; departure_at: string; transfers: number; duration?: number; link?: string;
  }>;
}

export function parseTp(body: TpResponse, job: FlightJob): RawFlight[] {
  return (body.data ?? []).filter((d) => d.departure_at.slice(0, 10) === job.date).map((d) => ({
    origin: d.origin_airport || d.origin,
    dest: d.destination_airport || d.destination,
    price: d.price,
    currency: (body.currency || 'aud').toUpperCase(),
    pax: 1,
    bagsIncluded: false,
    carrier: d.airline,
    carrierCode: d.airline,
    flights: d.flight_number ? `${d.airline}${d.flight_number}` : undefined,
    stops: d.transfers,
    durationMin: d.duration,
    dep: d.departure_at.slice(0, 16),
    url: d.link ? `https://www.aviasales.com${d.link}` : undefined,
  }));
}

export const travelpayouts: Provider = {
  id: 'travelpayouts',
  label: 'Aviasales cached prices (Travelpayouts)',
  kinds: ['flight'],
  live: false,
  note: 'Free cached prices (2-7 days old, per person). Indicative: used for cheap-date hints, not totals.',
  enabled: () => !!process.env.TRAVELPAYOUTS_TOKEN,
  monthlyLimit: () => envInt('TRAVELPAYOUTS_MONTHLY_LIMIT', 3000),
  cost: (job) => (job.kind === 'flight' ? pairs(job).length : 0),
  async searchFlights(job) {
    const items: RawFlight[] = [];
    let calls = 0;
    for (const [origin, destination] of pairs(job)) {
      calls++;
      const q = new URLSearchParams({
        origin, destination, departure_at: job.date, one_way: 'true', currency: 'aud', sorting: 'price', limit: '30',
        token: process.env.TRAVELPAYOUTS_TOKEN!,
      });
      const body = await getJson<TpResponse>(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
      if (!body.success) throw new Error(`Travelpayouts: ${body.error ?? 'failed'}`);
      items.push(...parseTp(body, job));
    }
    return { items, calls };
  },
};
