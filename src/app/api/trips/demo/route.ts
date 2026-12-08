import { NextResponse } from 'next/server';
import { handleRouteError } from '@/lib/tripsplit/api-helpers';
import { generateUniqueJoinCode, seedRajasthanTrip } from '@/lib/tripsplit/trip-service';

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const fresh = url.searchParams.get('fresh') === '1';
    const joinCode = fresh ? await generateUniqueJoinCode('RAJ') : 'RAJDEMO';
    const snapshot = await seedRajasthanTrip(joinCode, true);
    const admin = snapshot.members.find((m) => m.role === 'admin') ?? snapshot.members[0];
    return NextResponse.json({
      joinCode: snapshot.trip.join_code,
      trip: snapshot.trip,
      adminMemberId: admin?.id ?? null,
      snapshot,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
