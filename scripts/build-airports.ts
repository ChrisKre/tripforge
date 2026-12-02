// Builds src/data/airports.json (compact) from the OurAirports dump in the `airports-json` package.
// Keeps airports with an IATA code and scheduled service (large + medium), so the app can
// suggest the airports near any stop and autocomplete airport codes without a network call.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

type Raw = {
  type: string; name: string; latitude_deg: string; longitude_deg: string;
  iso_country: string; iso_region: string; municipality: string; scheduled_service: string; iata_code: string;
};

const require = createRequire(import.meta.url);
const file = require.resolve('airports-json/data/airports.json');
const raw: Raw[] = JSON.parse(readFileSync(file, 'utf8'));

const rows = raw
  .filter((a) => a.iata_code && /^[A-Z]{3}$/.test(a.iata_code) && a.scheduled_service === 'yes'
    && (a.type === 'large_airport' || a.type === 'medium_airport'))
  .map((a) => [
    a.iata_code,
    a.name,
    a.municipality || '',
    a.iso_country,
    Math.round(Number(a.latitude_deg) * 1e4) / 1e4,
    Math.round(Number(a.longitude_deg) * 1e4) / 1e4,
    a.type === 'large_airport' ? 'L' : 'M',
  ])
  .sort((x, y) => String(x[0]).localeCompare(String(y[0])));

writeFileSync(new URL('../src/data/airports.json', import.meta.url), JSON.stringify(rows));
console.log(`airports.json: ${rows.length} airports`);
