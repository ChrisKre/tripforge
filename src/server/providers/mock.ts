// Deterministic fake fares and hotels, for trying the app without API keys (MOCK_PROVIDER=1).
import { airport, haversineKm } from '@/lib/geo';
import { envInt, type Provider, type RawFlight, type RawHotel } from './types';

function rand(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const CARRIERS = [['UA', 'United'], ['DL', 'Delta'], ['AA', 'American'], ['WN', 'Southwest'], ['B6', 'JetBlue'], ['AS', 'Alaska']];

export const mock: Provider = {
  id: 'mock',
  label: 'Mock fares (demo)',
  kinds: ['flight', 'hotel'],
  live: true,
  note: 'Fake but stable prices, so the app can be tried without keys. Never enable in production.',
  enabled: () => process.env.MOCK_PROVIDER === '1',
  monthlyLimit: () => envInt('MOCK_MONTHLY_LIMIT', 100000),
  cost: () => 1,
  async searchFlights(job) {
    const items: RawFlight[] = [];
    for (const o of job.origins) for (const d of job.dests) {
      const a = airport(o);
      const b = airport(d);
      if (!a || !b || o === d) continue;
      const km = haversineKm(a, b);
      const r = rand(`${o}${d}${job.date}`);
      for (let k = 0; k < 4; k++) {
        const [code, name] = CARRIERS[Math.floor(r() * CARRIERS.length)];
        const stops = km > 9000 ? 1 : k === 0 ? 0 : Math.floor(r() * 2);
        const perPax = 60 + km * 0.11 * (0.7 + r() * 0.8) + stops * -25;
        const depH = 6 + Math.floor(r() * 14);
        const durMin = Math.round(km / 12.5 + 40 + stops * 90);
        items.push({
          origin: o, dest: d, price: Math.round(perPax * job.pax), currency: 'AUD', pax: job.pax, bagsIncluded: km > 9000,
          carrier: name, carrierCode: code, flights: `${code}${100 + Math.floor(r() * 8000)}`, stops, durationMin: durMin,
          dep: `${job.date}T${String(depH).padStart(2, '0')}:${k * 15 === 0 ? '05' : k * 15}`, via: stops ? ['DFW'] : [],
        });
      }
    }
    return { items, calls: 1 };
  },
  async searchHotels(job) {
    const r = rand(`${job.placeKey}${job.checkIn}`);
    const items: RawHotel[] = Array.from({ length: 6 }, (_, k) => ({
      name: `${job.name} ${['Inn', 'Suites', 'Hotel', 'Lodge', 'Motel', 'Resort'][k]}`,
      total: Math.round((110 + r() * 260) * job.nights * (job.guests > 2 ? 1.25 : 1)),
      currency: 'AUD', rating: Math.round((6.5 + r() * 3) * 10) / 10, reviews: Math.floor(r() * 4000),
      lat: job.lat + (r() - 0.5) * 0.05, lon: job.lon + (r() - 0.5) * 0.05,
    }));
    return { items, calls: 1 };
  },
};
