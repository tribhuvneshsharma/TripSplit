import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import {
  getTripSnapshotByCode,
  mapRpcError,
  resolvePlaceCoordinates,
} from '@/lib/tripsplit/trip-service';

const insertStopSchema = z.object({
  actorMemberId: z.string().uuid(),
  expectedRouteVersion: z.number().int().optional(),
  insertIndex: z.number().int().min(0),
  name: z.string().trim().min(1).max(120),
  modeToNext: z.enum(['car', 'bus', 'train', 'flight', 'bike', 'walking']).default('car'),
  prevModeToNext: z.enum(['car', 'bus', 'train', 'flight', 'bike', 'walking']).nullable().optional(),
  arrivalAt: z.string().nullable().optional(),
  departureAt: z.string().nullable().optional(),
  durationHours: z.number().min(0).max(9999).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = insertStopSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const coords = await resolvePlaceCoordinates(body.name);
    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_insert_route_stop', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_expected_route_version: body.expectedRouteVersion ?? null,
      p_insert_index: body.insertIndex,
      p_name: body.name,
      p_mode_to_next: body.modeToNext,
      p_arrival_at: body.arrivalAt ?? null,
      p_departure_at: body.departureAt ?? null,
      p_duration_hours: body.durationHours ?? null,
      p_notes: body.notes ?? '',
      p_lat: coords?.lat ?? null,
      p_lng: coords?.lng ?? null,
      p_prev_mode_to_next: body.prevModeToNext ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json(data, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
