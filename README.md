# TripForge

**A multi-modal trip search and optimisation engine, running on a simulated global travel market.**

TripForge plans long, multi-stop trips: several cities, flights and drives, a party that changes size along the way, fixed dates at some stops and flexible dates elsewhere. It answers the question real booking sites cannot: *which order of cities, which nights per stop, which dates, which airports and which ticket combinations make the whole trip cheapest (or fastest, or most comfortable)?*

Real fare APIs are rate-limited, paid and online-only, and their prices cannot be reproduced. So TripForge brings its own world: a **real-time simulation of the travel market**. It covers about 3,000 real airports, generated airline networks and schedules, fare classes with revenue-managed prices that react to simulated demand, hotels and car hire. Optional adapters for real providers (SerpApi Google Flights, Duffel, Travelpayouts) plug into the same interface.

## Why this project

It started as a personal tool for planning one complicated trip: Australia → USA (8 stops, two road trips) → Caribbean → home, with one traveller leaving halfway. Spreadsheets, booking sites and a static dashboard all fell short at the same point. None of them can optimise **the trip as a whole**:
- the order of the cities;
- how many nights to spend at each stop;
- moving one flight by a day;
- flying vs. driving a leg;
- one-way vs. multi-city tickets;
- three seats instead of two.

The first version (planner UI, pricing engine, live-price adapters) exists. The interesting and hard part is next: a market simulator realistic enough to make the optimiser meaningful, and a search and optimisation core fast enough to explore thousands of trip variants interactively.

## Status

| Area | State |
|---|---|
| Trip editor (map, timeline, stops, nights, airports, travellers per leg, fly/drive) | ✅ working |
| Pricing engine: options per leg, bag fees, car-hire chains, hotel nights, per-person shares | ✅ working, unit-tested |
| Date optimiser: dynamic programming over ±flex days with minimum nights and fixed-date stops | ✅ working, unit-tested |
| Price history in Postgres / PGlite, cheapest-day strip, sparkline, quota-aware live search (NDJSON streaming) | ✅ working |
| Provider adapters: SerpApi, Duffel, Travelpayouts, OSRM, ECB FX, plus a mock provider | ✅ (real providers optional, need internet) |
| **Market simulator** (world, airlines, schedules, fare classes and revenue management, hotels, cars, market clock) | 🔜 [roadmap](docs/ROADMAP.md) M1–M5 |
| **Itinerary routing** over schedules (Connection Scan, layover rules, self-transfer) | 🔜 M6 |
| **Ticket construction** (one-way, return, multi-city/open-jaw, fare combinability) | 🔜 M7 |
| **Whole-trip optimiser** (city order, nights, dates, modes, party splits; Pareto front) | 🔜 M8 |
| Simulator-backed UI, market explorer, scenario tools | 🔜 M9 |
| Scale and validation (benchmarks, invariants, calibration against stylised facts) | 🔜 M10 |

Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Milestones and success criteria: [docs/ROADMAP.md](docs/ROADMAP.md). Decision log: [docs/DECISIONS.md](docs/DECISIONS.md). Next user stories: [docs/BACKLOG.md](docs/BACKLOG.md).

## Run it

```bash
npm install
npm run seed:demo                 # a made-up demo trip (Sydney → Lisbon … Amsterdam → Sydney)
MOCK_PROVIDER=1 npm run dev       # http://localhost:3000, mock fares until the simulator lands
npm test                          # engine, provider parsers, database round trip
npx tsc --noEmit
```

Everything runs offline:
- the database is an embedded Postgres (PGlite) in `.pglite/`;
- the map draws land outlines from bundled Natural Earth data;
- the airport list is bundled.

Set `DATABASE_URL` for a real Postgres, and `NEXT_PUBLIC_MAP_TILES=1` for OpenStreetMap tiles when online.

## Stack

TypeScript end to end. Next.js 15 (App Router), React 19, Tailwind 4, Leaflet. Postgres via `postgres` or PGlite (WASM). Vitest. No GPU, no Docker, no external services required.

## Data

- **Airports:** OurAirports (public domain), via the `airports-json` package → `src/data/airports.json` (`npm run airports`).
- **Land outlines:** Natural Earth 110m (public domain) → `src/data/land.json`.
- **Everything else is made up:** travellers, trips, demand and prices (simulated). The repo contains no personal data, no real bookings and no credentials.

## Licence

MIT, see [LICENSE](LICENSE).
