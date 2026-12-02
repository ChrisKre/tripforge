import { describe, expect, it } from 'vitest';
import { applyDates, buildIndex, computeTrip, DEFAULT_SETTINGS, neededSearches, optimiseDates, schedule } from '@/lib/engine';
import { addDays } from '@/lib/dates';
import type { FlightQuote, QuoteBundle, TripDoc } from '@/lib/types';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const FRESH = '2026-12-02T10:00:00.000Z';

function trip(): TripDoc {
  return {
    startDate: '2027-09-09',
    travellers: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
    stops: [
      { id: 'mel', name: 'Melbourne', lat: -37.67, lon: 144.84, nights: 0, airports: ['MEL'], hotel: { mode: 'none' } },
      { id: 'lax', name: 'Los Angeles', lat: 33.94, lon: -118.41, nights: 3, airports: ['LAX'] },
      { id: 'hou', name: 'Houston', lat: 29.98, lon: -95.34, nights: 3, airports: ['IAH', 'HOU'] },
      { id: 'msy', name: 'New Orleans', lat: 29.99, lon: -90.26, nights: 2, airports: ['MSY'] },
      { id: 'mel2', name: 'Melbourne', lat: -37.67, lon: 144.84, nights: 0, airports: ['MEL'], hotel: { mode: 'none' } },
    ],
    legs: {
      'mel>lax': { mode: 'fly', travellers: ['a', 'b', 'c'], flexDays: 0 },
      'lax>hou': { mode: 'fly', travellers: ['a', 'b', 'c'], flexDays: 2 },
      'hou>msy': { mode: 'drive', travellers: ['a', 'b', 'c'], flexDays: 0 },
      'msy>mel2': { mode: 'fly', travellers: ['a', 'b'], flexDays: 0, arriveDayOffset: 2 },
    },
    settings: { ...DEFAULT_SETTINGS, includeHotels: true },
  };
}

let n = 0;
function fq(p: Partial<FlightQuote> & Pick<FlightQuote, 'origin' | 'dest' | 'date' | 'priceAud'>): FlightQuote {
  n++;
  return {
    id: `q${n}`, searchId: `s${n}`, provider: 'serpapi', pax: 3, bagsIncluded: true, carrier: 'Test Air', carrierCode: 'TA',
    flights: `TA${n}`, stops: 0, indicative: false, fetchedAt: FRESH, ...p,
  };
}

function bundle(flights: FlightQuote[], extra: Partial<QuoteBundle> = {}): QuoteBundle {
  return { flights, hotels: [], drives: [], searches: [], fx: { audPerUsd: 1.5, day: '2026-12-02', source: 'test' }, ...extra };
}

describe('schedule', () => {
  it('derives check-in/out dates from nights and arrival offsets', () => {
    const s = schedule(trip());
    expect(s.checkIn).toEqual(['2027-09-09', '2027-09-09', '2027-09-12', '2027-09-15', '2027-09-19']);
    expect(s.checkOut[3]).toBe('2027-09-17');
  });
});

describe('computeTrip', () => {
  it('picks the cheapest live fare, adds US bag fees only to bag-less short-haul fares, scales pax', () => {
    const doc = trip();
    const idx = buildIndex(bundle([
      fq({ origin: 'MEL', dest: 'LAX', date: '2027-09-09', priceAud: 3000 }),
      fq({ origin: 'MEL', dest: 'LAX', date: '2027-09-09', priceAud: 2500, provider: 'travelpayouts', indicative: true }),
      fq({ origin: 'LAX', dest: 'IAH', date: '2027-09-12', priceAud: 900, bagsIncluded: false, carrierCode: 'UA', carrier: 'United' }),
      fq({ origin: 'LAX', dest: 'HOU', date: '2027-09-12', priceAud: 950, bagsIncluded: true, carrierCode: 'WN' }),
      fq({ origin: 'MSY', dest: 'MEL', date: '2027-09-17', priceAud: 3300, pax: 3 }),
    ]));
    const r = computeTrip(doc, idx, NOW);
    // Indicative (cached) fare is cheaper but never auto-picked over a live fare.
    expect(r.legs[0].chosen?.totalAud).toBe(3000);
    // United without bags: 900 + 3 pax × US$40 × 1.5 = 1080 > 950 with bags → Southwest wins.
    expect(r.legs[1].options.map((o) => Math.round(o.totalAud))).toEqual([950, 1080]);
    expect(r.legs[1].chosen?.quote?.dest).toBe('HOU');
    // Leg home has 2 travellers; the only quote was for 3 → scaled to 2/3.
    expect(r.legs[3].chosen?.scaled).toBe(true);
    expect(r.legs[3].costAud).toBeCloseTo(2200);
    // The third traveller pays nothing for the flight home.
    const c = r.perPerson.find((p) => p.id === 'c')!;
    const a = r.perPerson.find((p) => p.id === 'a')!;
    expect(a.aud - c.aud).toBeCloseTo(1100, 0);
  });

  it('honours a picked flight, manual overrides and reports missing legs', () => {
    const doc = trip();
    doc.legs['lax>hou'].pick = { origin: 'LAX', dest: 'IAH', flights: 'UA1' };
    doc.legs['msy>mel2'].manualAud = 2000;
    const idx = buildIndex(bundle([
      fq({ origin: 'LAX', dest: 'IAH', date: '2027-09-12', priceAud: 1200, flights: 'UA1' }),
      fq({ origin: 'LAX', dest: 'HOU', date: '2027-09-12', priceAud: 800 }),
    ]));
    const r = computeTrip(doc, idx, NOW);
    expect(r.legs[0].status).toBe('missing');
    expect(r.legs[1].costAud).toBe(1200);
    expect(r.legs[3].status).toBe('manual');
    expect(r.legs[3].costAud).toBe(2000);
    expect(r.missing).toBe(1);
  });

  it('keeps only the latest search per provider/route/date as options', () => {
    const idx = buildIndex(bundle([
      fq({ origin: 'MEL', dest: 'LAX', date: '2027-09-09', priceAud: 2000, fetchedAt: '2026-11-01T00:00:00.000Z' }),
      fq({ origin: 'MEL', dest: 'LAX', date: '2027-09-09', priceAud: 2600, fetchedAt: FRESH }),
    ]));
    const r = computeTrip(trip(), idx, NOW);
    expect(r.legs[0].options).toHaveLength(1);
    expect(r.legs[0].costAud).toBe(2600);
  });

  it('prices drive legs with car hire and splits hotels between guests', () => {
    const doc = trip();
    const idx = buildIndex(bundle([], {
      drives: [{ key: '29.98,-95.34>29.99,-90.26', km: 560, hours: 5.3, provider: 'osrm', fetchedAt: FRESH }],
      hotels: [{ id: 'h1', searchId: 'hs', provider: 'booking', placeKey: '29.99,-90.26', placeName: 'New Orleans', checkIn: '2027-09-15', nights: 2, guests: 3, name: 'Hotel X', totalAud: 600, rating: 8.5, fetchedAt: FRESH }],
    }));
    const r = computeTrip(doc, idx, NOW);
    const drive = r.legs[2];
    const s = DEFAULT_SETTINGS.car;
    const fuel = (560 / 100) * s.litresPer100km * (s.fuelUsdPerGallon / 3.785) * 1.5;
    expect(drive.carHire?.days).toBe(1);
    expect(drive.costAud).toBeCloseTo(fuel + (s.perDayUsd + s.oneWayDropUsd) * 1.5, 5);
    expect(r.stops[3].hotel?.name).toBe('Hotel X');
    expect(r.totals.hotels).toBe(600);
  });
});

describe('optimiseDates', () => {
  it('moves a flexible leg to a cheaper date while respecting minimum nights', () => {
    const doc = trip();
    const flights = [
      fq({ origin: 'MEL', dest: 'LAX', date: '2027-09-09', priceAud: 3000 }),
      fq({ origin: 'MSY', dest: 'MEL', date: '2027-09-17', priceAud: 3000, pax: 2 }),
    ];
    for (let s = -2; s <= 2; s++) flights.push(fq({ origin: 'LAX', dest: 'IAH', date: addDays('2027-09-12', s), priceAud: s === -2 ? 400 : s === 1 ? 600 : 1000 }));
    const idx = buildIndex(bundle(flights));
    const r = computeTrip(doc, idx, NOW);
    const sug = optimiseDates(doc, idx, r)!;
    // -2 would leave Los Angeles with 1 night (≥ minNights 1) and is the cheapest.
    expect(sug.shifts).toEqual([0, -2, 0, 0]);
    expect(sug.saving).toBeCloseTo(600);
    expect(sug.nights).toEqual([0, 1, 5, 2, 0]);
    const applied = applyDates(doc, sug);
    expect(schedule(applied).checkOut[1]).toBe('2027-09-10');

    // With a 3-night minimum in LA, only later dates are allowed: +1 is the best.
    doc.stops[1].minNights = 3;
    const sug2 = optimiseDates(doc, idx, computeTrip(doc, idx, NOW))!;
    expect(sug2.shifts[1]).toBe(1);
  });
});

describe('neededSearches', () => {
  it('lists missing flight dates (with flex), road distances and hotels, skipping fresh coverage', () => {
    const doc = trip();
    const idx = buildIndex(bundle([], {
      searches: [{ id: 's1', provider: 'serpapi', kind: 'flight', origins: ['MEL'], dests: ['LAX'], date: '2027-09-09', pax: 3, fetchedAt: FRESH, status: 'ok', resultCount: 5 }],
    }));
    const r = computeTrip(doc, idx, NOW);
    const need = neededSearches(doc, idx, r, { withFlex: true, now: NOW });
    const flights = need.filter((x) => x.job.kind === 'flight');
    expect(flights.some((x) => x.label.startsWith('MEL → LAX'))).toBe(false);
    expect(flights.filter((x) => x.label.startsWith('LAX → IAH/HOU'))).toHaveLength(5);
    expect(need.some((x) => x.job.kind === 'drive')).toBe(true);
    expect(need.filter((x) => x.job.kind === 'hotel')).toHaveLength(3);
    // Missing base dates come before flex dates.
    expect(need.find((x) => x.job.kind === 'flight')?.priority).toBe(0);
  });
});
