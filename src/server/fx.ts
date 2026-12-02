// Exchange rates to AUD from Frankfurter (European Central Bank reference rates, free, no key).
// Cached per day in fx_rates; falls back to the last stored rate, then to a fixed default.
import { getDb } from './db';

const FALLBACK_AUD_PER_USD = 1.42; // used when no rate service is reachable (offline)
let memo: { day: string; rates: Map<string, number>; source: string } | null = null;

async function loadRates(): Promise<{ day: string; rates: Map<string, number>; source: string }> {
  const today = new Date().toISOString().slice(0, 10);
  if (memo && memo.day === today) return memo;
  const db = await getDb();
  const rows = await db.query<{ day: string; currency: string; aud_per_unit: number; source: string }>(
    'select day, currency, aud_per_unit, source from fx_rates where day = (select max(day) from fx_rates)');
  if (rows.length && rows[0].day === today) {
    memo = { day: today, rates: new Map(rows.map((r) => [r.currency, Number(r.aud_per_unit)])), source: rows[0].source };
    return memo;
  }
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=AUD', { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`frankfurter ${res.status}`);
    const body = (await res.json()) as { date: string; rates: Record<string, number> };
    const rates = new Map<string, number>(Object.entries(body.rates).map(([c, r]) => [c, 1 / r]));
    rates.set('AUD', 1);
    for (const [c, v] of rates) {
      await db.query(
        `insert into fx_rates (day, currency, aud_per_unit, source) values ($1,$2,$3,'ECB via frankfurter.app')
         on conflict (day, currency) do update set aud_per_unit = excluded.aud_per_unit`, [today, c, v]);
    }
    memo = { day: today, rates, source: `ECB ${body.date}` };
    return memo;
  } catch {
    if (rows.length) {
      memo = { day: today, rates: new Map(rows.map((r) => [r.currency, Number(r.aud_per_unit)])), source: `${rows[0].source} (${rows[0].day})` };
    } else {
      memo = { day: today, rates: new Map([['AUD', 1], ['USD', FALLBACK_AUD_PER_USD]]), source: 'default 1.42 (no rate service reachable)' };
    }
    return memo;
  }
}

export async function getFx(): Promise<{ audPerUsd: number; day: string; source: string }> {
  const r = await loadRates();
  return { audPerUsd: r.rates.get('USD') ?? FALLBACK_AUD_PER_USD, day: r.day, source: r.source };
}

export async function toAud(amount: number, currency: string): Promise<number> {
  const c = currency.toUpperCase();
  if (c === 'AUD') return amount;
  const r = await loadRates();
  const rate = r.rates.get(c);
  if (!rate) throw new Error(`No exchange rate for ${c}`);
  return amount * rate;
}
