import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { getTripSnapshotByCode, mapRpcError } from '@/lib/tripsplit/trip-service';

const reorderSchema = z.object({
  actorMemberId: z.string().uuid(),
  expectedRouteVersion: z.number().int().optional(),
  orderedStopIds: z.array(z.string().uuid()).min(2),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = reorderSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_reorder_route_stops', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_expected_route_version: body.expectedRouteVersion ?? null,
      p_ordered_stop_ids: body.orderedStopIds,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ routeVersion: data });
  } catch (err) {
    return handleRouteError(err);
  }
}
