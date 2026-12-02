// First/second checked bag fees in USD per person per flight (published airline fees, late 2026). Only applied to fares that do not include bags and fly within North America / the Caribbean;
// long-haul economy fares include a checked bag on the carriers on this route.
export const BAG_FEES_USD: Record<string, { first: number; second: number }> = {
  UA: { first: 40, second: 50 },
  DL: { first: 40, second: 50 },
  AA: { first: 50, second: 60 },
  WN: { first: 40, second: 50 },
  AS: { first: 40, second: 50 },
  B6: { first: 45, second: 60 },
  MX: { first: 45, second: 55 },
  F9: { first: 69, second: 79 },
  NK: { first: 60, second: 70 },
  FJ: { first: 0, second: 0 },
  QF: { first: 0, second: 0 },
};

const NORTH_AMERICA = new Set(['US', 'PR', 'CA', 'MX', 'VI', 'BS', 'DO', 'JM']);

export function isShortHaulAmericas(countryA?: string, countryB?: string): boolean {
  return !!countryA && !!countryB && NORTH_AMERICA.has(countryA) && NORTH_AMERICA.has(countryB);
}

export function bagFeeUsd(carrierCode: string | undefined, bags: number, fallbackUsd: number): number {
  if (bags <= 0) return 0;
  const fee = carrierCode ? BAG_FEES_USD[carrierCode] : undefined;
  const first = fee?.first ?? fallbackUsd;
  const second = fee?.second ?? fallbackUsd + 10;
  return first + (bags > 1 ? second * (bags - 1) : 0);
}
