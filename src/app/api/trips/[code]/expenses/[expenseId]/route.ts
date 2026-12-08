import { NextResponse } from 'next/server';
import * as z from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { handleRouteError, jsonError } from '@/lib/tripsplit/api-helpers';
import { convertMinorDeterministic, parseMajorToMinor } from '@/lib/tripsplit/currency';
import { buildAndValidateSplits } from '@/lib/tripsplit/split-engine';
import { getTripSnapshotByCode, mapRpcError } from '@/lib/tripsplit/trip-service';

const updateExpenseSchema = z.object({
  actorMemberId: z.string().uuid(),
  expectedVersion: z.number().int().optional(),
  title: z.string().trim().min(1).max(160),
  amount: z.union([z.string(), z.number()]),
  inputCurrency: z.string().trim().length(3).optional(),
  fxRate: z.number().positive().optional(),
  category: z.enum(['stay', 'food', 'transport', 'activities', 'shopping', 'other']),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expenseTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  paidByMemberId: z.string().uuid(),
  splitType: z.enum(['equal', 'exact']),
  selectedMemberIds: z.array(z.string().uuid()).min(1),
  exactShares: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  isUpfrontFixed: z.boolean().default(false),
  stopId: z.string().uuid().nullable().optional(),
  notes: z.string().max(1000).optional(),
});

const deleteExpenseSchema = z.object({
  actorMemberId: z.string().uuid(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ code: string; expenseId: string }> }
) {
  try {
    const { code, expenseId } = await context.params;
    const body = updateExpenseSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const actor = snapshot.members.find((m) => m.id === body.actorMemberId);
    if (!actor) return jsonError('Member not found in trip', 403, 'MEMBER_REQUIRED');

    const existingExp = snapshot.expenses.find((e) => e.id === expenseId);
    if (!existingExp) return jsonError('Expense not found', 404, 'EXPENSE_NOT_FOUND');

    const baseCurrency = snapshot.trip.base_currency;
    const inputCurrency = (body.inputCurrency || baseCurrency).toUpperCase();
    const rawMinor = parseMajorToMinor(body.amount, inputCurrency);
    if (rawMinor <= 0) {
      return jsonError('Expense amount must be greater than zero.', 400, 'INVALID_AMOUNT');
    }

    const isForeign = inputCurrency !== baseCurrency;
    const fxRate = isForeign ? body.fxRate ?? 1 : null;
    const amountMinor = isForeign
      ? convertMinorDeterministic(rawMinor, inputCurrency, baseCurrency, fxRate!)
      : rawMinor;

    let exactSharesMinor: Record<string, number> | undefined;
    if (body.splitType === 'exact') {
      exactSharesMinor = {};
      for (const memberId of body.selectedMemberIds) {
        const rawVal = body.exactShares?.[memberId] ?? '0';
        exactSharesMinor[memberId] = parseMajorToMinor(rawVal, baseCurrency);
      }
    }

    const hasExplicitTime = Boolean(body.expenseTime);
    const expenseAtIso = hasExplicitTime
      ? `${body.expenseDate}T${body.expenseTime}:00Z`
      : body.expenseDate === existingExp.expense_date
        ? existingExp.expense_at
        : `${body.expenseDate}T12:00:00Z`;

    const validatedSplits = buildAndValidateSplits({
      amountMinor,
      splitType: body.splitType,
      paidByMemberId: body.paidByMemberId,
      selectedMemberIds: body.selectedMemberIds,
      exactSharesByMemberId: exactSharesMinor,
      members: snapshot.members,
      expenseDate: body.expenseDate,
      expenseAtIso,
      hasExplicitTime,
      actorRole: actor.role,
      seedKey: expenseId,
    });

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase.rpc('rpc_upsert_expense', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: actor.id,
      p_expense_id: expenseId,
      p_expected_version: body.expectedVersion ?? null,
      p_title: body.title,
      p_amount_minor: amountMinor,
      p_currency: baseCurrency,
      p_category: body.category,
      p_expense_date: body.expenseDate,
      p_expense_time: body.expenseTime ?? null,
      p_expense_at: expenseAtIso,
      p_paid_by_member_id: body.paidByMemberId,
      p_split_type: body.splitType,
      p_is_upfront_fixed: body.isUpfrontFixed,
      p_stop_id: body.stopId ?? null,
      p_notes: body.notes ?? '',
      p_splits: validatedSplits,
      p_original_amount_minor: isForeign ? rawMinor : null,
      p_original_currency: isForeign ? inputCurrency : null,
      p_fx_rate: fxRate,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ expense: data });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ code: string; expenseId: string }> }
) {
  try {
    const { code, expenseId } = await context.params;
    const body = deleteExpenseSchema.parse(await req.json());
    const snapshot = await getTripSnapshotByCode(code);
    if (!snapshot) return jsonError('Trip not found', 404, 'TRIP_NOT_FOUND');

    const supabase = createServerSupabaseClient();
    const { error } = await supabase.rpc('rpc_delete_expense', {
      p_trip_id: snapshot.trip.id,
      p_join_code: snapshot.trip.join_code,
      p_actor_member_id: body.actorMemberId,
      p_expense_id: expenseId,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return jsonError(mapped.message, mapped.status, mapped.code);
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
