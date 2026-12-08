import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { generateStopAiGuide } from '@/lib/tripsplit/ai-guide';
import { estimateLegTravel } from '@/lib/tripsplit/geo';
import { getTripSnapshotByCode } from '@/lib/tripsplit/trip-service';

const guideReqSchema = z.object({
  actorMemberId: z.string().uuid().optional(),
  forceRefresh: z.boolean().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string; stopId: string }> }
) {
  try {
    const { code, stopId } = await context.params;
    const body = guideReqSchema.parse(await req.json().catch(() => ({})));
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const stopIndex = snapshot.stops.findIndex((s) => s.id === stopId);
    if (stopIndex === -1) return jsonError('Stop not found', 404, 'STOP_NOT_FOUND');

    const stop = snapshot.stops[stopIndex];
    if (stop.ai_guide && !body.forceRefresh) {
      return NextResponse.json({ aiGuide: stop.ai_guide, stop });
    }

    const prevStop = stopIndex > 0 ? snapshot.stops[stopIndex - 1] : null;
    const legEst = prevStop
      ? estimateLegTravel(
          prevStop.lat != null && prevStop.lng != null ? { lat: prevStop.lat, lng: prevStop.lng } : null,
          stop.lat != null && stop.lng != null ? { lat: stop.lat, lng: stop.lng } : null,
          prevStop.mode_to_next
        )
      : null;

    const aiGuide = await generateStopAiGuide({
      stopName: stop.name,
      prevStopName: prevStop?.name ?? null,
      modeFromPrev: prevStop?.mode_to_next ?? null,
      estimatedTravelLabel: legEst?.durationLabel ?? null,
      tripName: snapshot.trip.name,
    });

    const actorId =
      body.actorMemberId && snapshot.members.some((m) => m.id === body.actorMemberId)
        ? body.actorMemberId
        : snapshot.members[0]?.id;

    if (actorId) {
      const supabase = createServerSupabaseClient();
      await supabase.rpc('rpc_update_route_stop', {
        p_trip_id: snapshot.trip.id,
        p_join_code: snapshot.trip.join_code,
        p_actor_member_id: actorId,
        p_stop_id: stop.id,
        p_ai_guide: aiGuide,
      });
    }

    return NextResponse.json({ aiGuide });
  } catch (err) {
    return handleRouteError(err);
  }
}
