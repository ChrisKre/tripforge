import { NextResponse } from 'next/server';
import { getFx } from '@/server/fx';
import { providerInfo } from '@/server/search';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ providers: await providerInfo(), fx: await getFx() });
}
