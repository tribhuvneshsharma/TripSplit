import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { getTripSnapshotByCode, mapRpcError } from '@/lib/tripsplit/trip-service';

const memberUpdateSchema = z.object({
  actorMemberId: z.string().uuid(),
  status: z.enum(['active', 'left']).optional(),
  role: z.enum(['admin', 'member']).optional(),
  joinedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  joinedAt: z.string().datetime().optional(),
  leftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  leftAt: z.string().datetime().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; memberId: string }> }
) {
  try {
    const { code, memberId } = await context.params;
    const body = memberUpdateSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_update_member', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_target_member_id: memberId,
      p_status: body.status ?? null,
      p_role: body.role ?? null,
      p_joined_date: body.joinedDate ?? null,
      p_joined_at: body.joinedAt ?? null,
      p_left_date: body.leftDate ?? null,
      p_left_at: body.leftAt ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ member: data });
  } catch (err) {
    return handleRouteError(err);
  }
}
