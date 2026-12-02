import { NextResponse } from 'next/server';
import { blankTrip } from '@/lib/templates';
import type { TripDoc } from '@/lib/types';
import { createTrip, getTrip, listTrips } from '@/server/repo';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await listTrips());
}

/** Create a trip: { name, copyFrom?: tripId, doc?: TripDoc } */
export async function POST(req: Request) {
  const body = (await req.json()) as { name?: string; copyFrom?: string; doc?: TripDoc };
  let doc = body.doc;
  if (!doc && body.copyFrom) doc = (await getTrip(body.copyFrom))?.doc;
  const trip = await createTrip(body.name?.trim() || 'New trip', doc ?? blankTrip());
  return NextResponse.json(trip, { status: 201 });
}
