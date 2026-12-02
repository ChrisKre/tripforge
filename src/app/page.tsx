import { redirect } from 'next/navigation';
import { blankTrip } from '@/lib/templates';
import { createTrip, getPrimaryTrip } from '@/server/repo';

export const dynamic = 'force-dynamic';

/** Opens the primary trip (creating a blank one on first use). */
export default async function Home() {
  const trip = (await getPrimaryTrip()) ?? (await createTrip('My trip', blankTrip()));
  redirect(`/trip/${trip.id}`);
}
