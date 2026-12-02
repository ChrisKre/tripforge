import { describe, expect, it } from 'vitest';
import { parseSerpFlights, parseSerpHotels } from '@/server/providers/serpapi';
import { isoDurationMin, parseDuffel } from '@/server/providers/duffel';
import { parseTp } from '@/server/providers/travelpayouts';
import type { FlightJob, HotelJob } from '@/server/providers/types';

const job: FlightJob = { kind: 'flight', origins: ['LAX', 'BUR'], dests: ['IAH', 'HOU'], date: '2027-04-18', pax: 3 };

describe('SerpApi Google Flights parser', () => {
  it('maps itineraries to fares with airports, flight numbers, stops and times', () => {
    const rows = parseSerpFlights({
      search_metadata: { google_flights_url: 'https://www.google.com/travel/flights?x' },
      best_flights: [{
        flights: [
          { departure_airport: { id: 'LAX', time: '2027-04-18 06:00' }, arrival_airport: { id: 'DEN', time: '2027-04-18 09:30' }, airline: 'United', flight_number: 'UA 1234' },
          { departure_airport: { id: 'DEN', time: '2027-04-18 10:30' }, arrival_airport: { id: 'IAH', time: '2027-04-18 13:55' }, airline: 'United', flight_number: 'UA 567' },
        ],
        layovers: [{ id: 'DEN', duration: 60 }], total_duration: 415, price: 1290,
      }],
      other_flights: [
        { flights: [{ departure_airport: { id: 'BUR', time: '2027-04-18 08:00' }, arrival_airport: { id: 'HOU', time: '2027-04-18 13:10' }, airline: 'Southwest', flight_number: 'WN 88' }], total_duration: 190, price: 1100 },
        { flights: [{ departure_airport: { id: 'LAX', time: '2027-04-18 08:00' }, arrival_airport: { id: 'HOU', time: '2027-04-18 13:10' }, airline: 'Spirit' }] }, // no price → skipped
      ],
    }, job);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ origin: 'LAX', dest: 'IAH', price: 1290, currency: 'AUD', pax: 3, carrier: 'United', carrierCode: 'UA', flights: 'UA1234 + UA567', stops: 1, via: ['DEN'], dep: '2027-04-18T06:00', arr: '2027-04-18T13:55', durationMin: 415, bagsIncluded: false, url: 'https://www.google.com/travel/flights?x' });
    expect(rows[1]).toMatchObject({ origin: 'BUR', dest: 'HOU', carrierCode: 'WN', stops: 0 });
  });

  it('maps Google Hotels properties, falling back to nightly × nights and scaling ratings to 0-10', () => {
    const hj: HotelJob = { kind: 'hotel', placeKey: '1,2', name: 'Savannah', lat: 32.08, lon: -81.09, checkIn: '2027-04-25', nights: 2, guests: 3 };
    const rows = parseSerpHotels({
      properties: [
        { name: 'A', total_rate: { extracted_lowest: 420 }, overall_rating: 4.4, reviews: 900, gps_coordinates: { latitude: 32, longitude: -81 } },
        { name: 'B', rate_per_night: { extracted_lowest: 150 } },
        { name: 'C' },
      ],
    }, hj);
    expect(rows).toEqual([
      expect.objectContaining({ name: 'A', total: 420, rating: 8.8, lat: 32 }),
      expect.objectContaining({ name: 'B', total: 300 }),
    ]);
  });
});

describe('Duffel parser', () => {
  it('reads totals, carriers, bags and ISO durations', () => {
    expect(isoDurationMin('PT5H30M')).toBe(330);
    expect(isoDurationMin('P1DT2H')).toBe(1560);
    const rows = parseDuffel({
      data: {
        offers: [{
          total_amount: '812.40', total_currency: 'USD', owner: { name: 'American Airlines', iata_code: 'AA' },
          slices: [{
            duration: 'PT6H10M',
            segments: [
              { origin: { iata_code: 'LAX' }, destination: { iata_code: 'DFW' }, departing_at: '2027-04-18T07:00:00', arriving_at: '2027-04-18T12:00:00', marketing_carrier: { iata_code: 'AA', name: 'American Airlines' }, marketing_carrier_flight_number: '100', passengers: [{ baggages: [{ type: 'checked', quantity: 0 }] }] },
              { origin: { iata_code: 'DFW' }, destination: { iata_code: 'IAH' }, departing_at: '2027-04-18T13:00:00', arriving_at: '2027-04-18T14:10:00', marketing_carrier: { iata_code: 'AA', name: 'American Airlines' }, marketing_carrier_flight_number: '200' },
            ],
          }],
        }],
      },
    }, job);
    expect(rows[0]).toMatchObject({ origin: 'LAX', dest: 'IAH', price: 812.4, currency: 'USD', flights: 'AA100 + AA200', stops: 1, via: ['DFW'], durationMin: 370, bagsIncluded: false });
  });
});

describe('Travelpayouts parser', () => {
  it('keeps only the requested date and marks prices per person', () => {
    const rows = parseTp({
      success: true, currency: 'aud',
      data: [
        { origin: 'LAX', destination: 'HOU', origin_airport: 'LAX', destination_airport: 'HOU', price: 180, airline: 'WN', flight_number: 77, departure_at: '2027-04-18T09:00:00-07:00', transfers: 0, duration: 190, link: '/search/LAX1804HOU1' },
        { origin: 'LAX', destination: 'HOU', price: 150, airline: 'NK', departure_at: '2027-04-19T09:00:00-07:00', transfers: 0 },
      ],
    }, job);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pax: 1, price: 180, currency: 'AUD', flights: 'WN77', url: 'https://www.aviasales.com/search/LAX1804HOU1' });
  });
});
