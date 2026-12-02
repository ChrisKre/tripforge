// SerpApi: Google Flights (engine=google_flights) and Google Hotels (engine=google_hotels).
// One request covers all airport combinations (comma-separated departure_id / arrival_id).
// Docs: https://serpapi.com/google-flights-api, https://serpapi.com/google-hotels-api
// Prices are requested in AUD. Google Flights shows the total for all passengers and excludes checked
// bags on most fares; long-haul economy fares normally include one.
import { addDays } from '@/lib/dates';
import { envInt, getJson, isoLocal, type FlightJob, type HotelJob, type Provider, type RawFlight, type RawHotel } from './types';

interface SerpAirport { id: string; name?: string; time?: string }
interface SerpSegment {
  departure_airport: SerpAirport; arrival_airport: SerpAirport; duration?: number; airline?: string;
  flight_number?: string; travel_class?: string; extensions?: string[];
}
interface SerpItinerary {
  flights: SerpSegment[]; layovers?: Array<{ id: string; duration?: number }>; total_duration?: number; price?: number; type?: string;
}
export interface SerpFlightsResponse {
  search_metadata?: { status?: string; google_flights_url?: string };
  error?: string;
  best_flights?: SerpItinerary[];
  other_flights?: SerpItinerary[];
  price_insights?: { lowest_price?: number; price_level?: string; typical_price_range?: [number, number] };
}

export function parseSerpFlights(body: SerpFlightsResponse, job: FlightJob): RawFlight[] {
  const url = body.search_metadata?.google_flights_url;
  const all = [...(body.best_flights ?? []), ...(body.other_flights ?? [])];
  const out: RawFlight[] = [];
  for (const it of all) {
    if (!it.price || !it.flights?.length) continue;
    const first = it.flights[0];
    const last = it.flights[it.flights.length - 1];
    const numbers = it.flights.map((f) => (f.flight_number ?? '').replace(/\s+/g, '')).filter(Boolean);
    const airlines = [...new Set(it.flights.map((f) => f.airline).filter(Boolean))] as string[];
    out.push({
      origin: first.departure_airport.id,
      dest: last.arrival_airport.id,
      price: it.price,
      currency: 'AUD',
      pax: job.pax,
      bagsIncluded: false,
      carrier: airlines.join(' + ') || 'Unknown',
      carrierCode: numbers[0]?.slice(0, 2),
      flights: numbers.join(' + ') || undefined,
      stops: it.flights.length - 1,
      durationMin: it.total_duration,
      dep: isoLocal(first.departure_airport.time),
      arr: isoLocal(last.arrival_airport.time),
      via: it.layovers?.map((l) => l.id),
      url,
    });
  }
  return out;
}

interface SerpHotelsResponse {
  error?: string;
  search_metadata?: { google_hotels_url?: string };
  properties?: Array<{
    name: string; link?: string; overall_rating?: number; reviews?: number;
    gps_coordinates?: { latitude: number; longitude: number };
    rate_per_night?: { extracted_lowest?: number }; total_rate?: { extracted_lowest?: number };
  }>;
}

export function parseSerpHotels(body: SerpHotelsResponse, job: HotelJob): RawHotel[] {
  return (body.properties ?? []).flatMap((p) => {
    const total = p.total_rate?.extracted_lowest ?? (p.rate_per_night?.extracted_lowest ? p.rate_per_night.extracted_lowest * job.nights : undefined);
    if (!total) return [];
    return [{
      name: p.name, total, currency: 'AUD',
      rating: p.overall_rating ? Math.round(p.overall_rating * 20) / 10 : undefined, // 0-5 → 0-10
      reviews: p.reviews, lat: p.gps_coordinates?.latitude, lon: p.gps_coordinates?.longitude,
      url: p.link ?? body.search_metadata?.google_hotels_url,
    }];
  });
}

const STOPS_PARAM: Record<number, string> = { 0: '1', 1: '2', 2: '3' }; // SerpApi: 1 nonstop, 2 ≤1 stop, 3 ≤2 stops

export const serpapi: Provider = {
  id: 'serpapi',
  label: 'Google Flights & Hotels (SerpApi)',
  kinds: ['flight', 'hotel'],
  live: true,
  note: 'Live Google Flights fares incl. Southwest/Delta/AA/UA. Free 250 searches/month, US$25 = 1,000.',
  enabled: () => !!process.env.SERPAPI_KEY,
  monthlyLimit: () => envInt('SERPAPI_MONTHLY_LIMIT', 250),
  cost: () => 1,
  async searchFlights(job) {
    const q = new URLSearchParams({
      engine: 'google_flights', type: '2', departure_id: job.origins.join(','), arrival_id: job.dests.join(','),
      outbound_date: job.date, adults: String(job.pax), currency: 'AUD', hl: 'en', gl: 'au', api_key: process.env.SERPAPI_KEY!,
    });
    if (job.maxStops !== undefined && STOPS_PARAM[job.maxStops]) q.set('stops', STOPS_PARAM[job.maxStops]);
    const body = await getJson<SerpFlightsResponse>(`https://serpapi.com/search.json?${q}`);
    if (body.error && !/hasn't returned any results/i.test(body.error)) throw new Error(`SerpApi: ${body.error}`);
    return { items: parseSerpFlights(body, job), calls: 1, meta: body.price_insights ? { priceInsights: body.price_insights } : undefined };
  },
  async searchHotels(job) {
    const q = new URLSearchParams({
      engine: 'google_hotels', q: `${job.name} hotels`, check_in_date: job.checkIn, check_out_date: addDays(job.checkIn, job.nights),
      adults: String(job.guests), currency: 'AUD', hl: 'en', gl: 'au', api_key: process.env.SERPAPI_KEY!,
    });
    const body = await getJson<SerpHotelsResponse>(`https://serpapi.com/search.json?${q}`);
    if (body.error && !/hasn't returned any results/i.test(body.error)) throw new Error(`SerpApi: ${body.error}`);
    return { items: parseSerpHotels(body, job), calls: 1 };
  },
};
