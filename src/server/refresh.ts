// Daily re-price of the primary trip: the stalest / missing searches first, within a per-run budget.
import { buildIndex, computeTrip, neededSearches } from '@/lib/engine';
import { getPrimaryTrip, loadBundle } from './repo';
import { runJobs } from './search';

export async function refreshPrimaryTrip(budget: number): Promise<{ trip: string | null; planned: number; ran: number; results: number; errors: string[]; skipped: string[] }> {
  const trip = await getPrimaryTrip();
  if (!trip) return { trip: null, planned: 0, ran: 0, results: 0, errors: [], skipped: [] };
  const bundle = await loadBundle(trip.doc);
  const idx = buildIndex(bundle, trip.doc.settings.fxAudPerUsd);
  const result = computeTrip(trip.doc, idx);
  const needed = neededSearches(trip.doc, idx, result, { withFlex: false });
  const drives = needed.filter((n) => n.job.kind === 'drive');
  const paid = needed.filter((n) => n.job.kind !== 'drive').slice(0, budget);
  let results = 0;
  const errors: string[] = [];
  const skipped: string[] = [];
  for await (const ev of runJobs([...drives, ...paid].map((n) => n.job))) {
    if (ev.type === 'result') results += ev.flights.length + ev.hotels.length;
    if (ev.type === 'error') errors.push(`${ev.provider}: ${ev.error}`);
    if (ev.type === 'skipped') skipped.push(`${ev.provider}: ${ev.reason}`);
  }
  return { trip: trip.name, planned: needed.length, ran: drives.length + paid.length, results, errors, skipped };
}
