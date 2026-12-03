# Decisions

A log of architectural and product decisions. Add a new entry whenever a decision changes the design, a dependency or a convention, and mark replaced ones as *Superseded by D-xxx*. Never delete entries.

Format: **context** (why it came up) → **decision** → **consequences** (what follows, including the downsides).

---

## D-001: Simulate the travel market instead of relying on live fare APIs
*2026-12-03 · Accepted*

- **Context:** real fare sources (Google Flights via scrapers, airline NDC APIs, cached-price APIs) are online-only, rate-limited, often paid, and change their results minute to minute. That rules out reproducible tests, benchmarks and offline work, and caps how many searches an optimiser can afford.
- **Decision:** build a simulated global travel market (airports, airlines, schedules, fare classes, revenue management, hotels, cars, a market clock) and make it the default data source. Real providers stay as optional adapters behind the same `Provider` interface.
- **Consequences:**
  - The optimiser can issue thousands of searches per second.
  - Prices are reproducible from a seed.
  - Realism has to be earned: the simulator needs invariants and calibration against stylised facts (roadmap M10).
  - Results are not real prices; the UI must say so.

## D-002: Offline first
*2026-12-03 · Accepted*

- **Context:** the development desktop has no internet, and the app should also work without it.
- **Decision:**
  - reference data is bundled: airports (OurAirports) and land outlines (Natural Earth);
  - the database is embedded (PGlite) unless `DATABASE_URL` is set;
  - the map draws land outlines instead of tiles (`NEXT_PUBLIC_MAP_TILES=1` opts into OpenStreetMap);
  - exchange rates and road routing fall back to fixed values and estimates.
- **Consequences:**
  - No feature may require a network call.
  - New dependencies must be installable offline, which is an open question for the desktop (Q-1).

## D-003: Deterministic, seeded randomness
*2026-12-03 · Accepted*

- **Context:** a simulator that cannot reproduce a run cannot be debugged, tested or benchmarked.
- **Decision:**
  - all randomness comes from a seeded PRNG;
  - every module gets its own stream, derived by hashing `(worldSeed, moduleName, entityId)`, so adding a module or an entity does not change the numbers elsewhere;
  - `Math.random()` is not allowed in `src/sim/` or `src/search/`.
- **Consequences:**
  - Tests can assert exact values.
  - Golden-file tests become possible.
  - Changing a generator intentionally changes outputs; such changes must update their golden files in the same commit.

## D-004: No machine learning
*2026-12-03 · Accepted*

- **Context:** the project must not involve developing, training or evaluating ML models.
- **Decision:**
  - demand forecasting uses parametric statistics (Poisson arrivals, seasonality curves, booking curves);
  - pricing and seat allocation use classical operations research (EMSR-b);
  - search and optimisation use exact or heuristic algorithms: Connection Scan Algorithm (CSA), dynamic programming, branch and bound, large-neighbourhood search.
- **Consequences:** every model is explainable and testable; no training data or GPU is needed.

## D-005: TypeScript end to end, pure core modules
*2026-12-03 · Accepted*

- **Context:** one person maintains the UI, the server and the algorithms.
- **Decision:**
  - TypeScript everywhere, with Next.js 15 (App Router), React 19 and Tailwind 4;
  - the engine, the simulator and the search core are pure modules with no I/O, so they run in a test, in the server and, if needed, in a Web Worker;
  - hot paths use typed arrays (e.g. the CSA connection arrays).
- **Consequences:**
  - No second language and no native build steps.
  - Performance targets must be met in JavaScript; if one cannot be, record a new decision before introducing anything else (e.g. WASM).

## D-006: Postgres-compatible storage; append-only prices
*2026-12-03 · Accepted*

- **Context:** price history is a core feature.
- **Decision:**
  - PGlite locally, Postgres in deployment, the same SQL in both;
  - dates are stored as `YYYY-MM-DD` text and timestamps as ISO text, so both drivers return identical values;
  - quotes are never updated or deleted: history is a query over all searches.
- **Consequences:**
  - Storage grows with every search. The simulator will write snapshots in bulk, so it may need a separate snapshot table or aggregation (decide in M5).

## D-007: The UI talks to a `Backend` interface
*2026-12-03 · Accepted*

- **Context:** the same planner should work against the server routes today and an in-process simulator later.
- **Decision:** components use only `src/lib/backend.tsx` (trips, quotes, search stream, history, geocode). Browser dialogs (`alert`/`confirm`/`prompt`) are replaced by in-page dialogs.
- **Consequences:** a new data source is one Backend implementation; components need no changes.

## D-008: Money is AUD inside the engine
*2026-12-03 · Accepted*

- **Context:** sources quote in different currencies; the engine compares totals.
- **Decision:**
  - providers convert to AUD when storing a quote and keep the original price and currency next to it;
  - car-hire and fuel settings are in USD and converted with one rate per trip.
- **Consequences:** the simulator can price in local currencies and convert at the edge, like any provider.

## D-009: The simulator is a provider
*2026-12-03 · Accepted*

- **Context:** search, quotas, storage, price history and the UI already exist for real providers.
- **Decision:** the simulator exposes flight and hotel search through the existing `Provider` interface (`src/server/providers/types.ts`); its clock writes snapshots into the same tables.
- **Consequences:**
  - History charts, stale-price logic and "Update prices" work on simulated data from day one.
  - Routing and the optimiser (M6–M8) call the simulator directly for speed, rather than going through the provider layer.

## D-010: Made-up data only
*2026-12-03 · Accepted*

- **Decision:**
  - no real people, trips, bookings, accounts, keys or tokens in code, tests, fixtures or the database;
  - public-domain reference data (airports, land outlines) is allowed;
  - airlines, hotels and travellers are fictional.
- **Consequences:** the demo trip and all test fixtures use invented names.

---

## Open questions

- **Q-1, offline dependencies:** can `npm install` run on the desktop (preinstalled packages or a local cache)? If not, the stack has to be reduced to what is available. Ask the project contact.
- **Q-2, time zones:** schedules (M2) need each airport's time zone. Options:
  - (a) generate an airport → IANA zone table now, while online, and bundle it;
  - (b) approximate from longitude plus a country table.
  
  (a) is more realistic. Decide before M2.
- **Q-3, where the simulator runs:** in the Next.js server process (shared across tabs) or in a Web Worker per tab. It affects M5 (clock) and M9 (UI).
- **Q-4, timetable storage:** in-memory typed arrays rebuilt from the seed, vs. persisted tables. Rebuilding from the seed is preferred if building takes under a few seconds.
