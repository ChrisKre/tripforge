import { NextResponse } from 'next/server';
import { bearerOk } from '@/lib/session';
import { ingestSearch, validateIngest, type IngestSearch } from '@/server/ingest';

export const dynamic = 'force-dynamic';

/**
 * For scripts and external tools: POST { searches: IngestSearch[] } with `Authorization: Bearer $INGEST_TOKEN`.
 * Searches with a `ref` that was stored before are skipped, so re-sending is safe.
 */
export async function POST(req: Request) {
  if (!bearerOk(req.headers.get('authorization'), process.env.INGEST_TOKEN)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await req.json()) as { searches?: IngestSearch[] };
  const searches = body.searches ?? [];
  const errors: string[] = [];
  let stored = 0;
  let duplicates = 0;
  for (const [i, s] of searches.entries()) {
    const err = validateIngest(s);
    if (err) { errors.push(`#${i}: ${err}`); continue; }
    try {
      if (await ingestSearch(s)) stored++; else duplicates++;
    } catch (e) {
      errors.push(`#${i}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return NextResponse.json({ stored, duplicates, errors }, { status: errors.length && !stored ? 400 : 200 });
}
