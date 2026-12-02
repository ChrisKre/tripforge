// Database schema (Postgres). Idempotent: applied on first connection and by `npm run db:migrate`.
// Dates are stored as 'YYYY-MM-DD' text and timestamps as ISO-8601 UTC text, so the embedded
// PGlite (local) and Supabase Postgres (production) return exactly the same values.
export const SCHEMA = `
create table if not exists trips (
  id text primary key,
  name text not null,
  is_primary boolean not null default false,
  doc jsonb not null,
  created_at text not null,
  updated_at text not null
);

create table if not exists searches (
  id text primary key,
  provider text not null,
  kind text not null,               -- flight | hotel | drive
  origins text,                     -- comma-separated IATA codes
  dests text,
  date text,                        -- flight date / hotel check-in
  pax int,
  place_key text,
  nights int,
  fetched_at text not null,
  status text not null,             -- ok | empty | error
  result_count int not null default 0,
  meta jsonb,
  error text,
  source_ref text unique            -- id in the legacy JSON / ingest payload, for idempotent imports
);
create index if not exists searches_kind_date on searches (kind, date);

create table if not exists flight_quotes (
  id text primary key,
  search_id text not null references searches(id) on delete cascade,
  provider text not null,
  origin text not null,
  dest text not null,
  date text not null,
  pax int not null,
  price double precision not null,
  currency text not null,
  price_aud double precision not null,
  bags_included boolean not null default false,
  carrier text not null,
  carrier_code text,
  flights text,
  stops int not null default 0,
  duration_min int,
  dep text,
  arr text,
  via text,
  url text,
  indicative boolean not null default false,
  fetched_at text not null
);
create index if not exists flight_quotes_route on flight_quotes (origin, dest, date, fetched_at);

create table if not exists hotel_quotes (
  id text primary key,
  search_id text not null references searches(id) on delete cascade,
  provider text not null,
  place_key text not null,
  place_name text not null,
  check_in text not null,
  nights int not null,
  guests int not null,
  name text not null,
  total_aud double precision not null,
  rating double precision,
  reviews int,
  lat double precision,
  lon double precision,
  url text,
  fetched_at text not null
);
create index if not exists hotel_quotes_place on hotel_quotes (place_key, check_in);

create table if not exists drive_quotes (
  key text primary key,
  km double precision not null,
  hours double precision not null,
  provider text not null,
  fetched_at text not null
);

create table if not exists fx_rates (
  day text not null,
  currency text not null,
  aud_per_unit double precision not null,
  source text not null,
  primary key (day, currency)
);

create table if not exists provider_usage (
  provider text not null,
  month text not null,
  calls int not null default 0,
  primary key (provider, month)
);
`;
