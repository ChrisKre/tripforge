// Integration test against an in-memory PGlite database: save searches, load the bundle, ingest, quotas.
import { beforeAll, describe, expect, it } from 'vitest';

process.env.PGLITE_DIR = 'memory://';
process.env.MOCK_PROVIDER = '1';
process.env.MOCK_MONTHLY_LIMIT = '3';
delete process.env.DATABASE_URL;

const { blankTrip } = await import('@/lib/templates');
const { buildIndex, computeTrip } = await import('@/lib/engine');
const repo = await import('@/server/repo');
const { ingestSearch, validateIngest } = await import('@/server/ingest');
const { runJobs } = await import('@/server/search');

describe('database round trip', () => {
  let tripId = '';

  beforeAll(async () => {
    const doc = blankTrip('2027-09-09');
    doc.stops.splice(1, 0, { id: 'lax', name: 'Los Angeles', lat: 33.94, lon: -118.41, nights: 3, airports: ['LAX'] });
    tripId = (await repo.createTrip('Test', doc)).id;
  });

  it('creates, updates and lists trips', async () => {
    const t = await repo.getTrip(tripId);
    expect(t?.primary).toBe(true);
    await repo.updateTrip(tripId, { name: 'Renamed' });
    expect((await repo.listTrips())[0].name).toBe('Renamed');
  });

  it('ingests external results idempotently and loads them for the trip', async () => {
    const s = { kind: 'flight' as const, provider: 'kiwi', origin: 'MEL', dest: 'LAX', date: '2027-09-09', pax: 2, ref: 'r1', bagsIncluded: true, results: [{ price: 2400, carrier: 'Qantas', flights: 'QF93' }] };
    expect(validateIngest(s)).toBeNull();
    expect(await ingestSearch(s)).toBe(true);
    expect(await ingestSearch(s)).toBe(false);
    const t = (await repo.getTrip(tripId))!;
    const b = await repo.loadBundle(t.doc);
    expect(b.flights).toHaveLength(1);
    expect(b.flights[0]).toMatchObject({ provider: 'kiwi', priceAud: 2400, bagsIncluded: true, carrierCode: undefined });
    const r = computeTrip(t.doc, buildIndex(b));
    expect(r.legs[0].costAud).toBe(2400);
  });

  it('runs live searches through the providers and enforces the monthly quota', async () => {
    const jobs = [0, 1, 2, 3].map((d) => ({ kind: 'flight' as const, origins: ['LAX'], dests: ['MEL'], date: `2027-09-1${d}`, pax: 2 }));
    const events = [];
    for await (const ev of runJobs(jobs, ['mock'], 1)) events.push(ev);
    expect(events.filter((e) => e.type === 'result')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'skipped')).toHaveLength(1);
    expect((await repo.usageThisMonth()).mock).toBe(3);
    const hist = await repo.flightHistory(['LAX'], ['MEL'], '2027-09-10');
    expect(hist).toHaveLength(1);
    expect(hist[0].minAud).toBeGreaterThan(0);
  });
});
