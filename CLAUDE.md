# TripForge: notes for working sessions

Multi-modal trip search and optimisation on a simulated travel market. Read `README.md`, `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` (milestones M1–M10) first.

## Rules
- **Made-up data only.** No real people, bookings, accounts, keys or tokens. Real airports (OurAirports) and land outlines (Natural Earth) are public domain and fine.
- **Offline.** No step may need the internet. Real-provider adapters stay optional and off by default.
- **Deterministic.** Seed every random process; tests and benchmarks must reproduce exactly.
- **No machine learning.** Forecasting and pricing use parametric statistics and operations-research methods (e.g. EMSR-b).
- Money is AUD in the engine; providers convert at the edge.

## Commands
```bash
npm install
npm test && npx tsc --noEmit          # must pass before every commit
npm run seed:demo                     # made-up demo trip
MOCK_PROVIDER=1 npm run dev           # http://localhost:3000
npm run check:trip                    # print the primary trip as the engine prices it
```

## Layout
- `src/lib/engine.ts`: pure pricing engine and date optimiser (unit-tested in `tests/engine.test.ts`).
- `src/server/`: database (PGlite or Postgres), providers, search runner, ingest.
- `src/components/`: UI. It talks only to the `Backend` interface in `src/lib/backend.tsx`.
- Planned: `src/sim/` (market simulator, M1–M5) and `src/search/` (routing, tickets, optimiser, M6–M8).
