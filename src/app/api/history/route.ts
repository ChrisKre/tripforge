import { NextResponse } from 'next/server';
import { flightHistory } from '@/server/repo';

export const dynamic = 'force-dynamic';

/** Cheapest fare per search over time: ?origins=LAX,BUR&dests=IAH,HOU&date=2027-04-18 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const origins = (u.searchParams.get('origins') ?? '').split(',').filter(Boolean);
  const dests = (u.searchParams.get('dests') ?? '').split(',').filter(Boolean);
  const date = u.searchParams.get('date') ?? '';
  if (!origins.length || !dests.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'origins, dests, date required' }, { status: 400 });
  return NextResponse.json(await flightHistory(origins, dests, date));
}
