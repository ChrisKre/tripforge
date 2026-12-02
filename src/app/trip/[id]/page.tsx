import { notFound } from 'next/navigation';
import WebPlanner from '@/components/WebPlanner';
import { getTrip, listTrips } from '@/server/repo';

export const dynamic = 'force-dynamic';

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [trip, trips] = await Promise.all([getTrip(id), listTrips()]);
  if (!trip) notFound();
  return <WebPlanner initialTrip={trip} initialTrips={trips} />;
}
