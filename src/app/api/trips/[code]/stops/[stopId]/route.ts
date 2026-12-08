import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import {
  getTripSnapshotByCode,
  mapRpcError,
  resolvePlaceCoordinates,
} from '@/lib/tripsplit/trip-service';

const updateStopSchema = z.object({
  actorMemberId: z.string().uuid(),
  expectedVersion: z.number().int().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  modeToNext: z.enum(['car', 'bus', 'train', 'flight', 'bike', 'walking']).nullable().optional(),
  arrivalAt: z.string().nullable().optional(),
  departureAt: z.string().nullable().optional(),
  durationHours: z.number().min(0).max(9999).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

const deleteStopSchema = z.object({
  actorMemberId: z.string().uuid(),
  expectedRouteVersion: z.number().int().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; stopId: string }> }
) {
  try {
    const { code, stopId } = await context.params;
    const body = updateStopSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const coords = body.name ? await resolvePlaceCoordinates(body.name) : null;
    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_route_stop', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_stop_id: stopId,
      p_expected_version: body.expectedVersion ?? null,
      p_name: body.name ?? null,
      p_mode_to_next: body.modeToNext ?? null,
      p_clear_mode: body.modeToNext === null,
      p_arrival_at: body.arrivalAt ?? null,
      p_departure_at: body.departureAt ?? null,
      p_duration_hours: body.durationHours ?? null,
      p_notes: body.notes ?? null,
      p_lat: coords?.lat ?? null,
      p_lng: coords?.lng ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ stop: data });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ code: string; stopId: string }> }
) {
  try {
    const { code, stopId } = await context.params;
    const body = deleteStopSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_delete_route_stop', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_stop_id: stopId,
      p_expected_route_version: body.expectedRouteVersion ?? null,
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
