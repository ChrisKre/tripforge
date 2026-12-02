// Shared types for the trip document (what you edit) and price quotes (what providers return).
// Everything that is money is AUD unless a field says otherwise.

export type Mode = 'fly' | 'drive';

export interface Traveller {
  id: string;
  name: string;
}

export interface HotelChoice {
  mode: 'auto' | 'manual' | 'none';
  /** Total for the whole stay (all guests), AUD. Used when mode = manual (e.g. own Airbnb). */
  manualAud?: number;
  label?: string;
  url?: string;
}

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Nights spent here. The home stops at both ends have 0. */
  nights: number;
  /** IATA codes searched when flying to/from this stop (e.g. a small town served by three regional airports). */
  airports: string[];
  /** Optimiser never goes below this (defaults to settings.minNights). */
  minNights?: number;
  /** Dates are fixed (e.g. an event or a visit): the optimiser keeps check-in and nights. */
  locked?: boolean;
  hotel?: HotelChoice;
  /** Car hire days during the stay (not part of a drive leg). */
  carDays?: number;
  /** Between two drive legs: keep the rental car through this stay (default: only for stays of ≤2 nights). */
  keepCar?: boolean;
  note?: string;
}

/** A selected flight is remembered by route + flight numbers, because quote ids change on refresh. */
export interface FlightPick {
  origin: string;
  dest: string;
  flights: string;
}

export interface LegSettings {
  mode: Mode;
  /** Traveller ids on this leg. */
  travellers: string[];
  /** The date optimiser may move this departure by up to ± this many days. */
  flexDays: number;
  pick?: FlightPick;
  /** Override for the whole leg (party total, AUD), e.g. a fare found elsewhere. */
  manualAud?: number;
  manualLabel?: string;
  /** Arrival is this many days after departure (overnight flights). Check-in shifts with it. */
  arriveDayOffset?: number;
  maxStops?: number;
}

export interface CarSettings {
  perDayUsd: number;
  oneWayDropUsd: number;
  litresPer100km: number;
  fuelUsdPerGallon: number;
}

export interface TripSettings {
  includeHotels: boolean;
  checkedBagsPerPerson: number;
  /** First checked bag, USD, when the carrier is unknown (US domestic). */
  defaultBagUsd: number;
  /** Fixed AUD per USD; empty = latest ECB rate. */
  fxAudPerUsd?: number;
  minNights: number;
  /** Hotel review score (0-10) below which auto-picked hotels are ignored. */
  minHotelRating: number;
  /** Prices older than this are "stale" and offered for re-search. */
  ttlHours: number;
  car: CarSettings;
}

export interface TripDoc {
  startDate: string; // YYYY-MM-DD, departure day from the first stop
  travellers: Traveller[];
  stops: Stop[];
  /** Keyed by `${fromStopId}>${toStopId}`; missing entries get defaults. */
  legs: Record<string, LegSettings>;
  settings: TripSettings;
}

export interface Trip {
  id: string;
  name: string;
  primary: boolean;
  doc: TripDoc;
  updatedAt: string;
}

// ---------------------------------------------------------------- quotes

export interface FlightQuote {
  id: string;
  searchId: string;
  provider: string;
  origin: string;
  dest: string;
  date: string;
  /** Passengers the price is for. */
  pax: number;
  /** Total for `pax` passengers, AUD. */
  priceAud: number;
  bagsIncluded: boolean;
  carrier: string;
  carrierCode?: string;
  flights?: string;
  stops: number;
  durationMin?: number;
  dep?: string;
  arr?: string;
  via?: string[];
  url?: string;
  /** Cached / indicative price (e.g. Travelpayouts) or a hand estimate: never auto-picked over a live fare. */
  indicative: boolean;
  fetchedAt: string;
}

export interface HotelQuote {
  id: string;
  searchId: string;
  provider: string;
  placeKey: string;
  placeName: string;
  checkIn: string;
  nights: number;
  guests: number;
  name: string;
  /** Whole stay, all guests, AUD. */
  totalAud: number;
  /** 0-10. */
  rating?: number;
  reviews?: number;
  url?: string;
  fetchedAt: string;
}

export interface DriveQuote {
  key: string;
  km: number;
  hours: number;
  provider: string;
  fetchedAt: string;
}

export interface SearchRecord {
  id: string;
  provider: string;
  kind: 'flight' | 'hotel' | 'drive';
  origins?: string[];
  dests?: string[];
  date?: string;
  pax?: number;
  placeKey?: string;
  nights?: number;
  fetchedAt: string;
  status: 'ok' | 'error' | 'empty';
  resultCount: number;
  meta?: Record<string, unknown> | null;
  error?: string | null;
}

export interface QuoteBundle {
  flights: FlightQuote[];
  hotels: HotelQuote[];
  drives: DriveQuote[];
  searches: SearchRecord[];
  fx: { audPerUsd: number; day: string; source: string };
}

// ---------------------------------------------------------------- search jobs

export type SearchJob =
  | { kind: 'flight'; origins: string[]; dests: string[]; date: string; pax: number; maxStops?: number; /** checked bags per person to price in */ bags?: number }
  | { kind: 'hotel'; placeKey: string; name: string; lat: number; lon: number; checkIn: string; nights: number; guests: number }
  | { kind: 'drive'; key: string; from: { lat: number; lon: number }; to: { lat: number; lon: number } };

export interface ProviderInfo {
  id: string;
  label: string;
  kinds: Array<'flight' | 'hotel' | 'drive'>;
  enabled: boolean;
  live: boolean;
  /** 0 = no fixed limit. */
  monthlyLimit: number;
  usedThisMonth: number;
  /** The window the limit and usage refer to (default month). */
  period?: 'day' | 'month';
  note: string;
}
