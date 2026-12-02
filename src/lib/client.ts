'use client';
// Backend for the Next.js web app: the app's own HTTP routes (Postgres + server-side price providers).
import type { Backend, Bundle, HistoryPoint, Place, StreamEvent, TripSummary } from './backend';
import type { ProviderInfo, SearchJob, Trip } from './types';
import land from '@/data/land.json';

export { aud } from './backend';
export type { Bundle, StreamEvent, TripSummary } from './backend';

async function json<T>(res: Response): Promise<T> {
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('login required');
  }
  if (!res.ok) throw new Error((await res.text()).slice(0, 200));
  return res.json() as Promise<T>;
}

const send = (url: string, body: unknown, method = 'POST') =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Runs searches on the server and calls `onEvent` for every NDJSON event as it streams in. */
async function streamSearch(jobs: SearchJob[], onEvent: (ev: StreamEvent) => void): Promise<void> {
  const res = await send('/api/search', { jobs });
  if (res.status === 401) {
    window.location.href = '/login';
    return;
  }
  if (!res.ok || !res.body) throw new Error(`search failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl = buf.indexOf('\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as StreamEvent);
      nl = buf.indexOf('\n');
    }
  }
}

export const httpBackend: Backend = {
  kind: 'web',
  trips: () => fetch('/api/trips').then((r) => json<TripSummary[]>(r)),
  createTrip: ({ name, copyFrom }) => send('/api/trips', { name, copyFrom: copyFrom?.id }).then((r) => json<Trip>(r)),
  saveTrip: async (id, patch) => { await send(`/api/trips/${id}`, patch, 'PUT').then((r) => json<Trip>(r)); },
  deleteTrip: async (id) => { await fetch(`/api/trips/${id}`, { method: 'DELETE' }).then((r) => json(r)); },
  openTrip: (id) => { window.location.href = id ? `/trip/${id}` : '/'; },
  quotes: (doc) => send('/api/quotes', { doc }).then((r) => json<Bundle>(r)),
  providers: () => fetch('/api/providers').then((r) => json<{ providers: ProviderInfo[] }>(r)).then((r) => r.providers),
  history: (origins, dests, date) =>
    fetch(`/api/history?origins=${origins.join(',')}&dests=${dests.join(',')}&date=${date}`).then((r) => json<HistoryPoint[]>(r)),
  geocode: (q) => fetch(`/api/geocode?q=${encodeURIComponent(q)}`).then((r) => json<Place[]>(r)),
  search: (jobs, onEvent) => streamSearch(jobs, onEvent),
  sourcesNote: 'Road distances: OpenStreetMap routing (OSRM) when reachable, otherwise an estimate. Prices from scripts arrive via /api/ingest.',
  // Offline by default (land outlines); set NEXT_PUBLIC_MAP_TILES=1 to use OpenStreetMap tiles.
  mapLand: process.env.NEXT_PUBLIC_MAP_TILES === '1' ? undefined : (land as Array<Array<[number, number]>>),
  logout: async () => { await fetch('/api/login', { method: 'DELETE' }); window.location.href = '/login'; },
};
