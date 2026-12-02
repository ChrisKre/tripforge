// Duffel: airline content (incl. NDC) with real per-party totals and included bags. Searching is free;
// Duffel charges only for bookings (this app never books). One request per airport pair.
// Docs: https://duffel.com/docs/api/v2/offer-requests
import { envInt, getJson, pairs, type FlightJob, type Provider, type RawFlight } from './types';

interface DuffelSegment {
  origin: { iata_code: string }; destination: { iata_code: string }; departing_at: string; arriving_at: string;
  marketing_carrier: { iata_code: string; name: string }; marketing_carrier_flight_number: string;
  passengers?: Array<{ baggages?: Array<{ type: string; quantity: number }> }>;
}
export interface DuffelResponse {
  data: { offers: Array<{ total_amount: string; total_currency: string; owner: { name: string; iata_code: string }; slices: Array<{ duration?: string; segments: DuffelSegment[] }> }> };
}

/** ISO-8601 duration ("P1DT2H30M") → minutes. */
export function isoDurationMin(d?: string): number | undefined {
  if (!d) return undefined;
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(d);
  if (!m) return undefined;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export function parseDuffel(body: DuffelResponse, job: FlightJob): RawFlight[] {
  return body.data.offers.slice(0, 25).flatMap((o) => {
    const segs = o.slices[0]?.segments ?? [];
    if (!segs.length) return [];
    const first = segs[0];
    const last = segs[segs.length - 1];
    const checked = segs.every((s) => (s.passengers?.[0]?.baggages ?? []).some((b) => b.type === 'checked' && b.quantity > 0));
    return [{
      origin: first.origin.iata_code, dest: last.destination.iata_code,
      price: Number(o.total_amount), currency: o.total_currency, pax: job.pax, bagsIncluded: checked,
      carrier: [...new Set(segs.map((s) => s.marketing_carrier.name))].join(' + '),
      carrierCode: first.marketing_carrier.iata_code,
      flights: segs.map((s) => `${s.marketing_carrier.iata_code}${s.marketing_carrier_flight_number}`).join(' + '),
      stops: segs.length - 1, durationMin: isoDurationMin(o.slices[0].duration),
      dep: first.departing_at.slice(0, 16), arr: last.arriving_at.slice(0, 16),
      via: segs.slice(0, -1).map((s) => s.destination.iata_code),
    }];
  });
}

export const duffel: Provider = {
  id: 'duffel',
  label: 'Duffel (airline NDC)',
  kinds: ['flight'],
  live: true,
  note: 'Airline fares with bag rules; free to search. No Southwest. One request per airport pair.',
  enabled: () => !!process.env.DUFFEL_TOKEN,
  monthlyLimit: () => envInt('DUFFEL_MONTHLY_LIMIT', 500),
  cost: (job) => (job.kind === 'flight' ? pairs(job).length : 0),
  async searchFlights(job) {
    const items: RawFlight[] = [];
    let calls = 0;
    for (const [origin, destination] of pairs(job)) {
      calls++;
      const body = await getJson<DuffelResponse>('https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=20000', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.DUFFEL_TOKEN}`, 'Duffel-Version': 'v2',
          'Content-Type': 'application/json', Accept: 'application/json',
        },
        body: JSON.stringify({
          data: {
            slices: [{ origin, destination, departure_date: job.date }],
            passengers: Array.from({ length: job.pax }, () => ({ type: 'adult' })),
            cabin_class: 'economy',
            ...(job.maxStops !== undefined ? { max_connections: job.maxStops } : {}),
          },
        }),
      }, 45000);
      items.push(...parseDuffel(body, job));
    }
    return { items, calls };
  },
};
