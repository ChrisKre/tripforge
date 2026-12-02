import { NextResponse } from 'next/server';
import { bearerOk } from '@/lib/session';
import { refreshPrimaryTrip } from '@/server/refresh';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Vercel Cron (vercel.json) calls this daily with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  if (!bearerOk(req.headers.get('authorization'), process.env.CRON_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const budget = Number(process.env.CRON_DAILY_SEARCHES) || 6;
  return NextResponse.json(await refreshPrimaryTrip(budget));
}
