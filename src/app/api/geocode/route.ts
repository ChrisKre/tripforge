import { NextResponse } from 'next/server';
import { nearbyAirports, searchAirports } from '@/lib/geo';

export const dynamic = 'force-dynamic';

export interface Place {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  airports: string[];
}

/** Place search for "add stop": Open-Meteo geocoding (free, no key) with an offline airport-city fallback. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2) return NextResponse.json([]);
  const out: Place[] = [];
  try {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`, { signal: AbortSignal.timeout(5000) });
    const body = (await res.json()) as { results?: Array<{ name: string; latitude: number; longitude: number; admin1?: string; country?: string; population?: number }> };
    for (const r of body.results ?? []) {
      out.push({
        name: r.name, detail: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude,
        airports: nearbyAirports({ lat: r.latitude, lon: r.longitude }).slice(0, 3).map((a) => a.iata),
      });
    }
  } catch {
    // offline: fall through to the bundled airport list
  }
  if (!out.length) {
    for (const a of searchAirports(q)) {
      out.push({ name: a.city || a.name, detail: `${a.iata} · ${a.name}, ${a.country}`, lat: a.lat, lon: a.lon, airports: [a.iata, ...nearbyAirports(a).filter((n) => n.iata !== a.iata).slice(0, 2).map((n) => n.iata)] });
    }
  }
  return NextResponse.json(out);
}
