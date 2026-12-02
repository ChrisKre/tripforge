import { NextResponse } from 'next/server';
import type { TripDoc } from '@/lib/types';
import { deleteTrip, getTrip, updateTrip } from '@/server/repo';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const trip = await getTrip((await params).id);
  return trip ? NextResponse.json(trip) : NextResponse.json({ error: 'not found' }, { status: 404 });
}

export async function PUT(req: Request, { params }: Ctx) {
  const body = (await req.json()) as { name?: string; doc?: TripDoc; primary?: boolean };
  if (body.doc && (!Array.isArray(body.doc.stops) || body.doc.stops.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(body.doc.startDate))) {
    return NextResponse.json({ error: 'invalid trip document' }, { status: 400 });
  }
  const trip = await updateTrip((await params).id, body);
  return trip ? NextResponse.json(trip) : NextResponse.json({ error: 'not found' }, { status: 404 });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  await deleteTrip((await params).id);
  return NextResponse.json({ ok: true });
}
