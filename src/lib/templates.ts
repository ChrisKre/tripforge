import { DEFAULT_SETTINGS } from './engine';
import type { TripDoc } from './types';

export const uid = (p = 'x') => `${p}${Math.random().toString(36).slice(2, 9)}`;

/** A fresh trip: Melbourne → Melbourne for two travellers, ready for stops to be added. */
export function blankTrip(startDate = '2027-09-01'): TripDoc {
  const t1 = uid('t');
  const t2 = uid('t');
  return {
    startDate,
    travellers: [{ id: t1, name: 'Traveller 1' }, { id: t2, name: 'Traveller 2' }],
    stops: [
      { id: uid('s'), name: 'Melbourne', lat: -37.8136, lon: 144.9631, nights: 0, airports: ['MEL'], hotel: { mode: 'none' } },
      { id: uid('s'), name: 'Melbourne', lat: -37.8136, lon: 144.9631, nights: 0, airports: ['MEL'], hotel: { mode: 'none' } },
    ],
    legs: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}
