import airportRows from '@/data/airports.json';

export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  large: boolean;
}

type Row = [string, string, string, string, number, number, string];

export const AIRPORTS: Airport[] = (airportRows as Row[]).map(([iata, name, city, country, lat, lon, size]) => ({
  iata, name, city, country, lat, lon, large: size === 'L',
}));

const BY_IATA = new Map(AIRPORTS.map((a) => [a.iata, a]));

export function airport(iata: string): Airport | undefined {
  return BY_IATA.get(iata.toUpperCase());
}

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Airports with scheduled service near a point, nearest first. Large hubs get a wider radius. */
export function nearbyAirports(p: { lat: number; lon: number }, radiusKm = 120, hubRadiusKm = 220): Array<Airport & { km: number }> {
  return AIRPORTS.map((a) => ({ ...a, km: haversineKm(p, a) }))
    .filter((a) => a.km <= (a.large ? hubRadiusKm : radiusKm))
    .sort((x, y) => x.km - y.km)
    .slice(0, 8);
}

/** Simple airport/city search for the "add stop" box (works offline). */
export function searchAirports(q: string, limit = 8): Airport[] {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const exact = s.length === 3 ? BY_IATA.get(s.toUpperCase()) : undefined;
  const hits = AIRPORTS.filter((a) => a !== exact && (a.city.toLowerCase().startsWith(s) || a.name.toLowerCase().includes(s)))
    .sort((x, y) => Number(y.large) - Number(x.large));
  return [...(exact ? [exact] : []), ...hits].slice(0, limit);
}

/** Rough flight vs drive default: drive anything under ~450 km within the same country. */
export function defaultMode(a: { lat: number; lon: number; airports: string[] }, b: { lat: number; lon: number; airports: string[] }): 'fly' | 'drive' {
  const km = haversineKm(a, b);
  const ca = airport(a.airports[0] ?? '')?.country;
  const cb = airport(b.airports[0] ?? '')?.country;
  if (!a.airports.length || !b.airports.length) return 'drive';
  return km < 450 && ca === cb ? 'drive' : 'fly';
}

export function placeKey(p: { lat: number; lon: number }): string {
  return `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
}

export function driveKey(a: { lat: number; lon: number }, b: { lat: number; lon: number }): string {
  return `${placeKey(a)}>${placeKey(b)}`;
}

/** Estimated road distance/time when no routing result is cached yet. */
export function estimateDrive(a: { lat: number; lon: number }, b: { lat: number; lon: number }): { km: number; hours: number } {
  const km = haversineKm(a, b) * 1.25;
  return { km, hours: km / 85 };
}
