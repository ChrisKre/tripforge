# Roadmap

The goal: a planner that can answer *"what is the best way to do this whole trip?"* on a travel market that behaves like the real one, deterministic and fully offline.

Each milestone is roughly one to three working sessions and ends with tests, a benchmark where it matters, and something visible in the UI.

## Done (before the sessions)

- **Trip editor and pricing engine:** stops, nights, airports, travellers per leg, fly/drive, bag fees, car-hire chains, hotels, per-person shares.
- **Date optimiser:** dynamic programming over ±flex days with minimum nights and fixed-date stops.
- **Price history and live search:** price history in Postgres/PGlite; live search streamed as NDJSON, with a monthly quota per provider.
- **Provider adapters:** SerpApi, Duffel, Travelpayouts, OSRM, FX, mock.

## M1: World model

- Cities and airports from OurAirports, with metro areas (several airports per city).
- Population and tourism weights per city: synthetic but plausible, derived from airport size and region.
- Great-circle distances; a region and country graph.
- Seasonality profiles per region (e.g. northern summer peak, ski season, school holidays as parameters).
- Deterministic seeds: the same seed gives the same world.
- **Done when:** the world builds in under 2 s; a property test shows every metro area resolves to at least one airport; there is a world-explorer page.

## M2: Airline networks and schedules

- Generate about 150 fictional airlines: global hub carriers, regional, low-cost and leisure. They get hubs, fleets (seat counts, ranges, block-time model) and alliances.
- Network design: hub-and-spoke for full-service carriers, point-to-point for low-cost carriers. Route selection is driven by gravity-model demand between city pairs, subject to aircraft range and fleet size.
- A weekly schedule with banked hub waves and realistic block times, time zones and day-of-week patterns, rolled out over a 12-month horizon.
- **Done when:**
  - about 50k weekly flights are generated deterministically;
  - invariants hold (aircraft rotations are feasible, no flight is longer than the aircraft's range, minimum turn times are respected);
  - the schedule for any airport and day can be viewed.

## M3: Inventory, fares and revenue management

- Every flight leg has a seat inventory with fare classes (economy buckets, plus premium/business on long-haul).
- Fare ladders per market: one-way and return fares, advance-purchase and minimum-stay rules, bag-included vs. basic fares, carrier-specific bag fees.
- Revenue management: booking limits per class computed with EMSR-b from parametric demand forecasts, closing classes as load factor and time to departure change.
- **Done when:**
  - a booking-curve test shows prices rising toward departure on a busy route;
  - a party of 3 can be priced above 3 × the single-seat fare when the cheapest class has fewer than 3 seats left;
  - pricing one itinerary is fast (under 1 ms).

## M4: Hotels and ground transport

- Hotel inventory per city, generated with star levels, review scores and capacity.
- Occupancy-driven nightly rates with weekday/weekend and seasonal patterns, plus events that spike demand.
- Car hire per city: daily rates, one-way drop fees by distance and country, fuel cost per region.
- A road network approximation for driving times between nearby cities (great-circle distance × a terrain factor, plus ferry links).
- **Done when:** hotel and car quotes for any stop and date range are deterministic and consistent with occupancy.

## M5: Market clock and simulated demand

- A discrete-event clock that advances simulated time, either in real time or accelerated.
- Simulated travellers arrive as a Poisson process per market, scaled by seasonality, and book the cheapest acceptable option. That consumes seats and rooms, which moves prices.
- Snapshots go into the existing price-history tables, so the UI's history charts, stale-price logic and alerts work on simulated data.
- **Done when:**
  - the simulator can run a full year of bookings ahead of a departure date in under a few minutes;
  - prices for a watched trip visibly evolve;
  - re-running with the same seed reproduces the run exactly.

## M6: Itinerary routing

- Connection Scan Algorithm (CSA) over the generated timetable, for the earliest arrival and for profile queries (all good departures in a time window).
- Minimum connection times per airport, interline vs. same-carrier connections, opt-in self-transfer with longer buffers, maximum stops and maximum layover.
- Multi-airport origins and destinations (metro areas).
- **Done when:** a one-day origin–destination search over the full timetable returns its Pareto-optimal itineraries (price / duration / stops) in under 300 ms.

## M7: Ticket construction

- Price an itinerary as different ticket structures: separate one-ways, return, **multi-city / open-jaw on one ticket**, and mixed carriers. Use simplified, ATPCO-inspired combinability rules (fare component end points, open-jaw allowances, carrier and alliance rules).
- Split ticketing: buy part of a trip on one ticket and part on another when cheaper. This includes a party that splits (3 people outbound, 2 home plus 1 one-way).
- **Done when:** on generated test trips, the cheapest construction is found and explained (which tickets to buy), and it is never worse than separate one-ways.

## M8: Whole-trip optimiser

- Decision variables:
  - the order of the flexible cities (TSP with time windows);
  - nights per stop within limits;
  - departure dates within flexibility;
  - airport choice per stop;
  - fly vs. drive per leg;
  - ticket structure;
  - hotel choice per stop.
- Hard constraints: fixed-date stops, minimum and maximum nights, travellers joining or leaving, total trip length.
- Search: branch and bound with admissible lower bounds from cached cheapest fares, dynamic programming over dates (generalising today's optimiser), and large-neighbourhood search for big trips.
- Output: a Pareto front of cost / total travel time / number of early departures, plus "why" explanations.
- **Done when:** a 12-stop trip with 4 flexible cities, ±3 days per leg and 3 airport choices per stop is optimised in under 10 s, and the result matches exhaustive search on smaller instances.

## M9: UI on the simulator

- The planner switches between the simulated market and real providers through the same Backend interface.
- Market explorer: route maps, fare ladders and their seat availability, booking curves, hotel occupancy.
- Scenario tools: "what if I start a week later", "what if one traveller leaves earlier", and price alerts as the simulated clock advances.
- Results stream in progressively as the optimiser improves its best solution.

## M10: Scale, validation and hardening

- Benchmarks for world build, schedule size, routing latency, optimiser time, and memory.
- Invariant and property tests across modules (seat counts never negative, prices monotonic within a fare ladder, rotations feasible).
- Calibrate against stylised facts: booking-curve shapes, hub dominance, low-cost vs. full-service price gaps, seasonality amplitude.
- Persist simulator state and replay runs.

## Out of scope

- Booking real tickets, real payments or accounts.
- Any machine-learning model: forecasting uses classical parametric statistics and operations-research methods only.
- Scraping websites.
