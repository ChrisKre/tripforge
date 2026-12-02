import { NextResponse } from 'next/server';
import { getTrip, loadBundle } from '@/server/repo';
import { providerInfo } from '@/server/search';

export const dynamic = 'force-dynamic';

/** All stored quotes relevant to the trip (its airports, its dates ±8 days) plus provider status. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const trip = await getTrip((await params).id);
  if (!trip) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const [bundle, providers] = await Promise.all([loadBundle(trip.doc), providerInfo()]);
  return NextResponse.json({ ...bundle, providers });
}
