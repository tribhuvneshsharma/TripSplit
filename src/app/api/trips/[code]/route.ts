import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { getTripSnapshotByCode, mapRpcError } from '@/lib/tripsplit/trip-service';

const updateTripSchema = z.object({
  actorMemberId: z.string().uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(['planning', 'active', 'closed']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) {
      return jsonError('Trip not found. Check your join code or link.', 404, 'TRIP_NOT_FOUND');
    }
    return NextResponse.json(snapshot);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = updateTripSchema.parse(await req.json());
    const existing = await getTripSnapshotByCode(code);
    if (!existing) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_trip', {
      p_trip_id: existing.trip.id,
      p_join_code: existing.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_name: body.name ?? null,
      p_status: body.status ?? null,
      p_start_date: body.startDate ?? null,
      p_end_date: body.endDate ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ trip: data });
  } catch (err) {
    return handleRouteError(err);
  }
}
