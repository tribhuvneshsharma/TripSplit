import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { getTripSnapshotByCode, mapRpcError } from '@/lib/tripsplit/trip-service';

const settlementSchema = z.object({
  actorMemberId: z.string().uuid(),
  fromMemberId: z.string().uuid(),
  toMemberId: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  isSettled: z.boolean(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = settlementSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_toggle_settlement_paid', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_from_member_id: body.fromMemberId,
      p_to_member_id: body.toMemberId,
      p_amount_minor: body.amountMinor,
      p_is_settled: body.isSettled,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ settlement: data });
  } catch (err) {
    return handleRouteError(err);
  }
}
