# Backlog

User stories for the next milestone, each the input for one implementing session (or part of one). Later milestones are listed as epics; break them into stories when the previous milestone is done.

**Draft:** these are a starting point. Edit, split or reorder them before each session.

Status: `todo` · `doing` · `done`. Size: S (< 1 session) · M (about 1 session) · L (more than 1 session).

---

## M1: World model

Goal: a deterministic world of cities, metro areas and airports with demand weights and seasonality: the foundation for networks, schedules and prices. See [ROADMAP](ROADMAP.md#m1-world-model).

### US-1.1: Seeded random streams · S · todo
As a developer, I want a seeded PRNG with independent named streams, so that every generator is reproducible and adding one does not change the others (D-003).
- `src/sim/random.ts`: a small fast PRNG (e.g. sfc32) seeded from a 32-bit hash of `(seed, ...keys)`.
- Helpers: `uniform`, `int`, `normal`, `lognormal`, `poisson`, `pick`, `weightedPick`, `shuffle`.
- Tests:
  - the same seed and keys give the same sequence; different keys give uncorrelated sequences;
  - distribution sanity checks on 100k samples (mean and variance within tolerance).
- A lint check, or at least a test, that fails if `Math.random` appears under `src/sim/` or `src/search/`.

### US-1.2: Richer airport dataset · S · todo
As the world builder, I want each airport's continent, region (ISO 3166-2), size class and scheduled-service flag, so that regions, seasonality and network roles can be assigned.
- Extend `scripts/build-airports.ts` and `src/data/airports.json` (OurAirports via `airports-json`, already in `node_modules`).
- Keep the file small: compact rows, no unused fields. Report the size in the script output.
- Settle Q-2 (time zones) here if option (a) is chosen, while the data is being regenerated anyway.
- Tests: known airports have the expected continent and region; no duplicate IATA codes.

### US-1.3: Metro areas · M · todo
As a traveller, I want cities with several airports (e.g. London, New York) treated as one destination, so that searches and the optimiser consider all of them.
- Group airports into metro areas by municipality name and distance (e.g. ≤ 80 km, same country), with a deterministic tie-break.
- Every airport belongs to exactly one metro area; every metro area has ≥ 1 airport; the largest airport is the metro's main airport.
- Expose `world.metro(id)`, `world.metroOfAirport(iata)`, `world.metrosNear(lat, lon, km)`.
- Property tests over the whole dataset.

### US-1.4: Demand weights per city · M · todo
As the network generator (M2), I want a population weight and a tourism weight per metro area, so that a gravity model can estimate demand between city pairs.
- Synthetic but plausible:
  - population weight from airport size classes and counts;
  - tourism weight from region profiles plus seeded noise.
- Document the formulas in code and add an entry to DECISIONS.md.
- Tests: deterministic; large hubs rank above small regional airports; weights normalised.

### US-1.5: Regions and seasonality · M · todo
As the demand model (M5), I want a seasonality curve per region, so that demand and prices follow realistic yearly patterns.
- Region profiles: northern and southern hemisphere summer peaks, ski regions, tropical wet/dry seasons, holiday spikes as parameters.
- A smooth daily multiplier for a date and region (sum of harmonics plus spikes), with mean 1 over a year.
- Tests: mean ≈ 1; the peak month is correct per hemisphere; continuous across the new year.

### US-1.6: Distances and the region graph · S · todo
As routing and the generators, I want fast great-circle distances and a region/country adjacency graph.
- Cached haversine with a precomputed unit-vector table per airport (typed arrays).
- A region graph for "domestic", "short-haul" and "long-haul" classification.
- Benchmark: 1M distance lookups well under 1 s.

### US-1.7: World build API and benchmark · S · todo
As every later module, I want `buildWorld(seed)` returning an immutable world object in under 2 s.
- `npm run bench:world` prints the build time and counts (airports, metros, regions).
- A golden test: a hash of the world built with seed 42 is fixed; intentional generator changes update it in the same commit.

### US-1.8: World explorer page · M · todo
As the developer and a user, I want a page that shows the generated world, so that I can see whether it looks plausible.
- `/world`: map of metro areas sized by population weight and coloured by tourism weight; select one for its airports, region and seasonality curve (sparkline for the year).
- A seed input that rebuilds the world.
- Works offline (land-outline map).

---

## Later milestones (epics)

| Epic | Milestone | First stories to write |
|---|---|---|
| E2 Airline networks and schedules | M2 | Carrier generator (types, hubs, alliances) · fleet and block-time model · gravity-model route selection · weekly patterns and hub banks · rotation feasibility · dated timetable over 12 months · schedule viewer |
| E3 Fares and revenue management | M3 | Fare ladders and rules · seat inventory per flight and class · EMSR-b booking limits · bag policies · itinerary pricing API · party-size pricing |
| E4 Hotels and ground | M4 | Hotel generator · occupancy pricing · events · car hire and drop fees · driving-time model with ferries |
| E5 Market clock | M5 | Discrete-event loop · Poisson booking arrivals · snapshot writer · accelerated and real-time modes · simulator Provider (D-009) |
| E6 Routing | M6 | CSA earliest arrival · profile queries · connection-time rules · metro-area origins and destinations · Pareto filtering · benchmarks |
| E7 Ticket construction | M7 | Fare components · combinability rules · open-jaw · split tickets and split parties · explanations |
| E8 Whole-trip optimiser | M8 | Problem model · bounds from cached fares · branch and bound · DP over dates (generalise `optimiseDates`) · large-neighbourhood search · Pareto front · exhaustive cross-check |
| E9 Simulator UI | M9 | Simulator Backend · market explorer · scenarios · streaming optimiser results · price alerts |
| E10 Scale and validation | M10 | Benchmark suite · invariant tests · stylised-fact calibration · replay |

## Done
- Trip editor, pricing engine, date optimiser, price history, provider adapters, demo trip (before the sessions).
