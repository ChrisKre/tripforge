import { NextResponse } from 'next/server';
import type { TripDoc } from '@/lib/types';
import { loadBundle } from '@/server/repo';
import { providerInfo } from '@/server/search';

export const dynamic = 'force-dynamic';

/** Stored quotes relevant to an (unsaved) trip document: its airports, its dates ±8 days, plus provider status. */
export async function POST(req: Request) {
  const { doc } = (await req.json()) as { doc: TripDoc };
  if (!doc?.stops?.length) return NextResponse.json({ error: 'doc required' }, { status: 400 });
  const [bundle, providers] = await Promise.all([loadBundle(doc), providerInfo()]);
  return NextResponse.json({ ...bundle, providers });
}
