// Prints the primary trip as the engine prices it (legs, stays, totals, needed searches).
//   npx tsx scripts/check-trip.ts
import { buildIndex, computeTrip, neededSearches, optimiseDates } from '../src/lib/engine';
import { getDb } from '../src/server/db';
import { getPrimaryTrip, loadBundle } from '../src/server/repo';

const trip = await getPrimaryTrip();
if (!trip) throw new Error('no trip');
const bundle = await loadBundle(trip.doc);
const idx = buildIndex(bundle, trip.doc.settings.fxAudPerUsd);
const r = computeTrip(trip.doc, idx);
const aud = (n: number) => `A$${Math.round(n).toLocaleString('en-AU')}`;
console.log(`${trip.name} · fx ${r.audPerUsd} (${bundle.fx.source}) · ${bundle.flights.length} flight quotes loaded`);
for (const l of r.legs) {
  const car = l.carHire ? `, car ${l.carHire.days}d ${aud(l.carHire.aud)}` : '';
  console.log(`${l.date} ${l.from.name} → ${l.to.name} [${l.settings.mode}, ${l.pax} pax] ${aud(l.costAud)} ${l.status} · ${l.chosen?.label ?? '-'} (${l.chosen?.provider ?? ''}${car}) · ${l.options.length} options`);
}
for (const s of r.stops) {
  if (!s.nights) continue;
  const h = s.hotel ? `${s.hotel.name} ${aud(s.hotel.totalAud)}${s.hotel.approx ? ' ~' : ''}` : '-';
  console.log(`  ${s.checkIn} ${s.stop.name} ${s.nights}n hotel ${h}`);
}
console.log('totals', Object.fromEntries(Object.entries(r.totals).map(([k, v]) => [k, aud(v)])), 'end', r.endDate);
console.log('per person', r.perPerson.map((p) => `${p.name} ${aud(p.aud)}`).join(', '));
const opt = optimiseDates(trip.doc, idx, r);
console.log('optimiser', opt ? { saving: aud(opt.saving), shifts: opt.shifts.join(',') } : null);
const need = neededSearches(trip.doc, idx, r, { withFlex: true });
console.log(`needed searches: ${need.length}`, need.slice(0, 6).map((n) => `${n.reason}: ${n.label}`));
await (await getDb()).close();
