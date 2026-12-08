import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import {
  generateUniqueJoinCode,
  getTripSnapshotByCode,
  mapRpcError,
  resolvePlaceCoordinates,
} from '@/lib/tripsplit/trip-service';

const createTripSchema = z.object({
  name: z.string().trim().min(1).max(120),
  origin: z.string().trim().min(1).max(120),
  destination: z.string().trim().min(1).max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseCurrency: z.string().trim().length(3).default('INR'),
  adminName: z.string().trim().min(1).max(80),
  adminColor: z.string().trim().optional(),
  initialMode: z.enum(['car', 'bus', 'train', 'flight', 'bike', 'walking']).default('train'),
  intermediateStops: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        modeToNext: z.enum(['car', 'bus', 'train', 'flight', 'bike', 'walking']).default('car'),
      })
    )
    .max(20)
    .optional(),
});

export async function POST(req: Request) {
  try {
    const body = createTripSchema.parse(await req.json());
    if (body.endDate < body.startDate) {
      return jsonError('End date must be on or after start date', 400, 'INVALID_DATES');
    }

    const supabase = createServerSupabaseClient();
    const [originCoords, destCoords] = await Promise.all([
      resolvePlaceCoordinates(body.origin),
      resolvePlaceCoordinates(body.destination),
    ]);

    let createdData: { trip: { id: string; join_code: string }; member: { id: string } } | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = await generateUniqueJoinCode('TRP');
      const { data, error } = await supabase.rpc('rpc_create_trip', {
        p_join_code: code,
        p_name: body.name,
        p_origin: body.origin,
        p_destination: body.destination,
        p_start_date: body.startDate,
        p_end_date: body.endDate,
        p_base_currency: body.baseCurrency.toUpperCase(),
        p_admin_name: body.adminName,
        p_admin_color: body.adminColor || '#0f766e',
        p_initial_mode: body.initialMode,
        p_origin_lat: originCoords?.lat ?? null,
        p_origin_lng: originCoords?.lng ?? null,
        p_dest_lat: destCoords?.lat ?? null,
        p_dest_lng: destCoords?.lng ?? null,
        p_is_demo: false,
      });

      if (!error && data) {
        createdData = data;
        break;
      }
      if (error && !error.message.includes('duplicate key')) {
        const mapped = mapRpcError(error);
        return jsonError(mapped.message, mapped.status, mapped.code);
      }
    }

    if (!createdData) {
      return jsonError('Could not allocate unique join code, please try again.', 500, 'CODE_CONFLICT');
    }

    // Optional intermediate stops added during trip creation
    if (body.intermediateStops && body.intermediateStops.length > 0) {
      for (let idx = 0; idx < body.intermediateStops.length; idx++) {
        const stop = body.intermediateStops[idx];
        const coords = await resolvePlaceCoordinates(stop.name);
        await supabase.rpc('rpc_insert_route_stop', {
          p_trip_id: createdData.trip.id,
          p_join_code: createdData.trip.join_code,
          p_actor_member_id: createdData.member.id,
          p_expected_route_version: null,
          p_insert_index: idx + 1,
          p_name: stop.name,
          p_mode_to_next: stop.modeToNext,
          p_lat: coords?.lat ?? null,
          p_lng: coords?.lng ?? null,
        });
      }
    }

    const snapshot = await getTripSnapshotByCode(createdData.trip.join_code);
    return NextResponse.json(
      {
        trip: snapshot?.trip ?? createdData.trip,
        member: createdData.member,
        snapshot,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
