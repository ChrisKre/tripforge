// Road distance/time from the public OSRM demo server (OpenStreetMap routing, free, fair use).
// Falls back to a straight-line estimate when it cannot be reached.
import { estimateDrive } from '@/lib/geo';
import { getJson } from './types';

export async function routeDrive(from: { lat: number; lon: number }, to: { lat: number; lon: number }): Promise<{ km: number; hours: number; provider: string }> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`;
    const body = await getJson<{ code: string; routes?: Array<{ distance: number; duration: number }> }>(url, {
      headers: { 'User-Agent': 'personal-trip-planner/0.1' },
    }, 12000);
    const r = body.routes?.[0];
    if (body.code !== 'Ok' || !r) throw new Error(`osrm ${body.code}`);
    return { km: r.distance / 1000, hours: r.duration / 3600, provider: 'osrm' };
  } catch {
    return { ...estimateDrive(from, to), provider: 'estimate' };
  }
}
