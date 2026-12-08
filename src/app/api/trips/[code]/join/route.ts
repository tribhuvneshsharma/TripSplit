import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { mapRpcError } from '@/lib/tripsplit/trip-service';

const joinSchema = z.object({
  name: z.string().trim().min(1).max(80),
  avatarColor: z.string().trim().optional(),
  joinedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  joinedAt: z.string().datetime().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = joinSchema.parse(await req.json());
    const supabase = createServerSupabaseClient();

    const { data, error } = await supabase.rpc('rpc_join_trip', {
      p_join_code: code.trim().toUpperCase(),
      p_member_name: body.name,
      p_avatar_color: body.avatarColor || '#2563eb',
      p_joined_date: body.joinedDate ?? null,
      p_joined_at: body.joinedAt ?? null,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json(data, { status: data?.existing ? 200 : 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
