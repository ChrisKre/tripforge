# Architecture

```
                         ┌──────────────────────── UI (Next.js, React) ────────────────────────┐
                         │ trip editor · map · timeline · leg options · history · optimiser    │
                         └───────────────┬───────────────────────────────────────┬─────────────┘
                                         │ Backend interface (src/lib/backend.tsx)
                     ┌───────────────────┴──────────────┐          ┌──────────┴───────────────┐
                     │ httpBackend → API routes          │          │ (planned) simulator      │
                     │ /api/quotes /api/search (NDJSON)  │          │ backend, in-process      │
                     └───────────────────┬──────────────┘          └──────────┬───────────────┘
                                         │                                     │
     ┌───────────────────────────────────┴─────────────────────────────────────┴──────────────┐
     │ engine (src/lib/engine.ts, pure)                                                        │
     │ schedule · options per leg · bag fees · car chains · hotels · totals · date optimiser   │
     │ (planned) routing (CSA) · ticket construction · whole-trip optimiser                    │
     └───────────────────────────────────┬────────────────────────────────────────────────────┘
                                         │ quotes (flight / hotel / drive)
     ┌───────────────────────────────────┴────────────────────────────────────────────────────┐
     │ providers (src/server/providers): mock · serpapi · duffel · travelpayouts · osrm        │
     │ (planned) sim: world · airlines · schedule · inventory+RM · hotels · cars · clock        │
     └───────────────────────────────────┬────────────────────────────────────────────────────┘
                                         │
                         Postgres / PGlite: trips · searches · flight_quotes · hotel_quotes ·
                                            drive_quotes · fx_rates · provider_usage
```

## Today's modules

| Path | Role |
|---|---|
| `src/lib/types.ts` | The trip document and the quote types. The trip document holds stops (with airports, nights, locks), legs keyed by stop pair (mode, travellers, flex days, picks, manual prices) and settings. |
| `src/lib/engine.ts` | Pure pricing engine. `schedule()` → dates; `buildIndex()` → latest quotes per provider/route/date and search coverage; `computeTrip()` → options, choices, totals, per-person shares; `optimiseDates()` → DP over ±flex days; `neededSearches()` → which searches would bring the trip up to date. |
| `src/lib/geo.ts`, `bags.ts`, `dates.ts` | Airports (bundled), distances, drive estimates, bag fees, date maths. |
| `src/server/search.ts` | Runs jobs on all enabled providers with per-provider monthly quotas, converts to AUD and stores everything (append-only history). |
| `src/server/repo.ts`, `schema.ts`, `db.ts` | SQL access. PGlite and Postgres speak the same SQL. Dates and timestamps are stored as text for identical behaviour. |
| `src/components/*` | Planner UI. It talks only to the `Backend` interface. |

## Planned simulator (`src/sim/`, M1–M5)

- **`world`**: cities, metro areas, airports, demand weights, seasonality; deterministic from a seed.
- **`airlines`**: carriers, hubs, fleets, alliances; network design from gravity-model demand.
- **`schedule`**: weekly patterns → dated flights over 12 months; aircraft rotations; time zones.
- **`inventory`**: seats per flight and fare class; fare ladders and rules; EMSR-b booking limits.
- **`hotels`, `cars`**: inventory and occupancy-driven rates; drop fees; fuel.
- **`clock`**: discrete-event loop; Poisson booking arrivals; price snapshots written to the existing quote tables.
- **`provider`**: a `Provider` implementation (`kinds: flight, hotel`) so the existing search pipeline, quotas, history and UI work unchanged.

## Planned search core (`src/search/`, M6–M8)

- **`csa`**: a Connection Scan Algorithm over sorted connection arrays (typed arrays for speed), for earliest-arrival and profile queries, with multi-airport origins and destinations and connection-time rules.
- **`tickets`**: fare-component construction and combinability (one-way, return, open-jaw, split tickets, split parties).
- **`optimiser`**: branch and bound + DP + large-neighbourhood search over city order, nights, dates, airports, modes and ticket structure. Pareto front with explanations.

## Principles

- **Deterministic:** every random process is seeded, so tests and benchmarks are reproducible.
- **Pure core:** the engine, routing and optimiser are pure TypeScript with no I/O, so they run in the browser, the server or a test.
- **Append-only prices:** every quote is kept with its fetch or simulation time. History is a query, not a separate system.
- **Offline first:** nothing requires the internet; real providers are optional adapters.
