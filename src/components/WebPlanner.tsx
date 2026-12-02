'use client';
import { BackendProvider, DialogProvider, type TripSummary } from '@/lib/backend';
import { httpBackend } from '@/lib/client';
import type { Trip } from '@/lib/types';
import Planner from './Planner';

/** The planner wired to the web app's own server routes. */
export default function WebPlanner(props: { initialTrip: Trip; initialTrips: TripSummary[] }) {
  return (
    <BackendProvider value={httpBackend}>
      <DialogProvider>
        <Planner {...props} />
      </DialogProvider>
    </BackendProvider>
  );
}
