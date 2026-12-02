// Creates a demo trip with made-up travellers, so a fresh checkout has something to plan.
// Prices come from the provider(s) you enable; with MOCK_PROVIDER=1 the app fills them in on first open.
//   npm run seed:demo
import { DEFAULT_SETTINGS } from '../src/lib/engine';
import { nearbyAirports } from '../src/lib/geo';
import { uid } from '../src/lib/templates';
import type { LegSettings, Stop, TripDoc } from '../src/lib/types';
import { getDb } from '../src/server/db';
import { createTrip } from '../src/server/repo';

const travellers = [{ id: uid('t'), name: 'Alex' }, { id: uid('t'), name: 'Sam' }, { id: uid('t'), name: 'Jordan (leaves in Paris)' }];
const all = travellers.map((t) => t.id);

const place = (name: string, lat: number, lon: number, nights: number, extra: Partial<Stop> = {}): Stop => ({
  id: uid('s'), name, lat, lon, nights, airports: nearbyAirports({ lat, lon }).filter((a) => a.large).slice(0, 2).map((a) => a.iata), ...extra,
});

const stops: Stop[] = [
  place('Sydney', -33.87, 151.21, 0, { airports: ['SYD'], hotel: { mode: 'none' } }),
  place('Lisbon', 38.72, -9.14, 3),
  place('Seville', 37.39, -5.98, 2, { airports: ['SVQ'] }),
  place('Madrid', 40.42, -3.70, 2),
  place('Barcelona', 41.39, 2.17, 3, { airports: ['BCN'] }),
  place('Paris', 48.86, 2.35, 4, { locked: true, note: 'Fixed dates: conference' }),
  place('Amsterdam', 52.37, 4.90, 3),
  place('Sydney', -33.87, 151.21, 0, { airports: ['SYD'], hotel: { mode: 'none' } }),
];

const two = all.slice(0, 2);
const plan: Array<['fly' | 'drive', string[], number, number?]> = [
  ['fly', all, 2], ['drive', all, 0], ['drive', all, 0], ['fly', all, 1], ['fly', all, 1], ['fly', two, 1], ['fly', two, 2, 1],
];
const legs: Record<string, LegSettings> = {};
plan.forEach(([mode, t, flexDays, arriveDayOffset], i) => {
  legs[`${stops[i].id}>${stops[i + 1].id}`] = { mode, travellers: t, flexDays, ...(arriveDayOffset ? { arriveDayOffset } : {}) };
});
// Sydney → Europe arrives the next day.
legs[`${stops[0].id}>${stops[1].id}`].arriveDayOffset = 1;

const doc: TripDoc = { startDate: '2027-09-03', travellers, stops, legs, settings: { ...DEFAULT_SETTINGS } };
const trip = await createTrip('Demo: Iberia, Paris & Amsterdam', doc, { primary: true });
console.log(`demo trip created: ${trip.name} (${trip.id})`);
await (await getDb()).close();
