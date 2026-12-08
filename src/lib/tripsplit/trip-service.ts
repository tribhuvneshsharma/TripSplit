import { randomInt } from 'node:crypto';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { lookupKnownCoordinates, geocodePlaceServer } from './geo';
import { buildAndValidateSplits } from './split-engine';
import type {
  Expense,
  ExpenseSplit,
  RouteStop,
  SettlementPayment,
  Trip,
  TripActivity,
  TripMember,
  TripSnapshot,
} from './types';

export function mapRpcError(err: { message?: string; code?: string } | null | undefined): {
  status: number;
  code: string;
  message: string;
} {
  const raw = err?.message || 'Unknown database error';
  if (raw.includes('TRIP_NOT_FOUND')) {
    return { status: 404, code: 'TRIP_NOT_FOUND', message: 'Trip not found or join code mismatch.' };
  }
  if (raw.includes('TRIP_CLOSED')) {
    return {
      status: 409,
      code: 'TRIP_CLOSED',
      message: 'This trip is closed for final settlement. Ask the Trip Admin to reopen it before making edits.',
    };
  }
  if (raw.includes('ADMIN_REQUIRED')) {
    return {
      status: 403,
      code: 'ADMIN_REQUIRED',
      message: 'Only a Trip Admin can perform this action.',
    };
  }
  if (raw.includes('ADMIN_OVERRIDE_REQUIRED') || raw.includes('Only a Trip Admin')) {
    return {
      status: 403,
      code: 'ADMIN_OVERRIDE_REQUIRED',
      message: raw.includes('Only a Trip Admin')
        ? raw
        : 'Only a Trip Admin can include a late joiner or early leaver outside their active window.',
    };
  }
  if (raw.includes('ADMIN_OR_OWNER_REQUIRED')) {
    return {
      status: 403,
      code: 'ADMIN_OR_OWNER_REQUIRED',
      message: 'Only the Trip Admin or the person who paid/created this expense can delete it.',
    };
  }
  if (raw.includes('MEMBER_REQUIRED')) {
    return {
      status: 403,
      code: 'MEMBER_REQUIRED',
      message: 'Please select or join as a trip member before making edits.',
    };
  }
  if (raw.includes('VERSION_CONFLICT')) {
    return {
      status: 409,
      code: 'VERSION_CONFLICT',
      message: 'Another collaborator updated this item just now. We refreshed the latest state—please review and retry.',
    };
  }
  if (raw.includes('MIN_TWO_STOPS_REQUIRED')) {
    return {
      status: 400,
      code: 'MIN_TWO_STOPS_REQUIRED',
      message: 'A trip route must have at least an origin and a destination.',
    };
  }
  if (raw.includes('SPLIT_SUM_MISMATCH')) {
    return {
      status: 400,
      code: 'SPLIT_SUM_MISMATCH',
      message: 'Split shares must sum up exactly to the expense total.',
    };
  }
  if (raw.includes('LAST_ADMIN')) {
    return {
      status: 400,
      code: 'LAST_ADMIN',
      message: 'The trip must have at least one Trip Admin.',
    };
  }
  if (raw.includes('STOP_NOT_FOUND') || raw.includes('EXPENSE_NOT_FOUND') || raw.includes('MEMBER_NOT_FOUND')) {
    return { status: 404, code: 'NOT_FOUND', message: 'Requested record was not found (it may have been removed by a collaborator).' };
  }
  return { status: 400, code: 'BAD_REQUEST', message: raw };
}

export async function getTripSnapshotByCode(joinCode: string): Promise<TripSnapshot | null> {
  const supabase = createServerSupabaseClient();
  const normalized = joinCode.trim().toUpperCase();

  const { data: trip, error: tripErr } = await supabase
    .from('trips')
    .select('*')
    .eq('join_code', normalized)
    .maybeSingle();

  if (tripErr) throw new Error(tripErr.message);
  if (!trip) return null;

  const [membersRes, stopsRes, expensesRes, splitsRes, settlementsRes, activityRes] =
    await Promise.all([
      supabase
        .from('trip_members')
        .select('*')
        .eq('trip_id', trip.id)
        .order('joined_date', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('route_stops')
        .select('*')
        .eq('trip_id', trip.id)
        .is('deleted_at', null)
        .order('order_index', { ascending: true }),
      supabase
        .from('expenses')
        .select('*')
        .eq('trip_id', trip.id)
        .is('deleted_at', null)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('expense_splits')
        .select('*')
        .eq('trip_id', trip.id)
        .eq('is_active', true),
      supabase.from('settlement_payments').select('*').eq('trip_id', trip.id),
      supabase
        .from('trip_activity')
        .select('*')
        .eq('trip_id', trip.id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

  if (membersRes.error) throw new Error(membersRes.error.message);
  if (stopsRes.error) throw new Error(stopsRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);
  if (splitsRes.error) throw new Error(splitsRes.error.message);
  if (settlementsRes.error) throw new Error(settlementsRes.error.message);
  if (activityRes.error) throw new Error(activityRes.error.message);

  return {
    trip: trip as Trip,
    members: (membersRes.data ?? []) as TripMember[],
    stops: (stopsRes.data ?? []) as RouteStop[],
    expenses: (expensesRes.data ?? []) as Expense[],
    splits: (splitsRes.data ?? []) as ExpenseSplit[],
    settlements: (settlementsRes.data ?? []) as SettlementPayment[],
    activity: (activityRes.data ?? []) as TripActivity[],
  };
}

export async function generateUniqueJoinCode(prefix = 'TRP'): Promise<string> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[randomInt(0, alphabet.length)];
  }
  return `${prefix}${suffix}`;
}

export async function resolvePlaceCoordinates(name: string) {
  return lookupKnownCoordinates(name) ?? (await geocodePlaceServer(name));
}

export async function seedRajasthanTrip(joinCode: string, isDemo = true): Promise<TripSnapshot> {
  const supabase = createServerSupabaseClient();
  const existing = await getTripSnapshotByCode(joinCode);
  if (existing) return existing;

  const delhiCoords = lookupKnownCoordinates('Delhi');
  const udaipurCoords = lookupKnownCoordinates('Udaipur');
  const jaipurCoords = lookupKnownCoordinates('Jaipur');
  const ajmerCoords = lookupKnownCoordinates('Ajmer');
  const pushkarCoords = lookupKnownCoordinates('Pushkar');

  // Day 1-6 anchored around 2026-12-05 .. 2026-12-10 (so Day 4 = 2026-12-08)
  const { data: created, error: createErr } = await supabase.rpc('rpc_create_trip', {
    p_join_code: joinCode,
    p_name: 'Rajasthan Heritage Loop',
    p_origin: 'Delhi',
    p_destination: 'Udaipur',
    p_start_date: '2026-12-05',
    p_end_date: '2026-12-10',
    p_base_currency: 'INR',
    p_admin_name: 'Aman',
    p_admin_color: '#0f766e',
    p_initial_mode: 'train',
    p_origin_lat: delhiCoords?.lat ?? null,
    p_origin_lng: delhiCoords?.lng ?? null,
    p_dest_lat: udaipurCoords?.lat ?? null,
    p_dest_lng: udaipurCoords?.lng ?? null,
    p_is_demo: isDemo,
  });

  if (createErr) {
    // Handle concurrent first-load race cleanly
    const retry = await getTripSnapshotByCode(joinCode);
    if (retry) return retry;
    throw new Error(createErr.message);
  }

  const trip = created.trip as Trip;
  const aman = created.member as TripMember;

  // Join Riya & Karan on Day 1, and Neha on Day 4 (2026-12-08)
  const [riyaRes, karanRes, nehaRes] = await Promise.all([
    supabase.rpc('rpc_join_trip', {
      p_join_code: joinCode,
      p_member_name: 'Riya',
      p_avatar_color: '#d97706',
      p_joined_date: '2026-12-05',
      p_joined_at: '2026-12-05T08:15:00Z',
    }),
    supabase.rpc('rpc_join_trip', {
      p_join_code: joinCode,
      p_member_name: 'Karan',
      p_avatar_color: '#2563eb',
      p_joined_date: '2026-12-05',
      p_joined_at: '2026-12-05T08:20:00Z',
    }),
    supabase.rpc('rpc_join_trip', {
      p_join_code: joinCode,
      p_member_name: 'Neha',
      p_avatar_color: '#9333ea',
      p_joined_date: '2026-12-08',
      p_joined_at: '2026-12-08T10:30:00Z',
    }),
  ]);

  const riya = riyaRes.data.member as TripMember;
  const karan = karanRes.data.member as TripMember;
  const neha = nehaRes.data.member as TripMember;
  const members = [aman, riya, karan, neha];

  // Build route: Delhi (0) -> Jaipur (1) -> Ajmer (2) -> Pushkar (3) -> Udaipur (4)
  const jaipurInsert = await supabase.rpc('rpc_insert_route_stop', {
    p_trip_id: trip.id,
    p_join_code: joinCode,
    p_actor_member_id: aman.id,
    p_expected_route_version: null,
    p_insert_index: 1,
    p_name: 'Jaipur',
    p_mode_to_next: 'car',
    p_arrival_at: '2026-12-05T10:45',
    p_departure_at: '2026-12-07T09:00',
    p_duration_hours: 46,
    p_notes: 'Pink City stay: Amer Fort, Hawa Mahal & Bapu Bazaar',
    p_lat: jaipurCoords?.lat ?? null,
    p_lng: jaipurCoords?.lng ?? null,
  });
  const jaipurStop = jaipurInsert.data.stop as RouteStop;

  const pushkarInsert = await supabase.rpc('rpc_insert_route_stop', {
    p_trip_id: trip.id,
    p_join_code: joinCode,
    p_actor_member_id: aman.id,
    p_expected_route_version: null,
    p_insert_index: 2,
    p_name: 'Pushkar',
    p_mode_to_next: 'bus',
    p_arrival_at: '2026-12-07T17:15',
    p_departure_at: '2026-12-09T08:30',
    p_duration_hours: 39,
    p_notes: 'Neha joins on Day 4; Brahma Temple, Pushkar Lake & sunset ghats',
    p_lat: pushkarCoords?.lat ?? null,
    p_lng: pushkarCoords?.lng ?? null,
  });
  const pushkarStop = pushkarInsert.data.stop as RouteStop;

  // Insert Ajmer in the middle between Jaipur and Pushkar (index 2)
  const ajmerInsert = await supabase.rpc('rpc_insert_route_stop', {
    p_trip_id: trip.id,
    p_join_code: joinCode,
    p_actor_member_id: riya.id,
    p_expected_route_version: null,
    p_insert_index: 2,
    p_name: 'Ajmer',
    p_mode_to_next: 'car',
    p_arrival_at: '2026-12-07T11:30',
    p_departure_at: '2026-12-07T16:30',
    p_duration_hours: 5,
    p_notes: 'Added mid-trip on Day 3 between Jaipur and Pushkar',
    p_lat: ajmerCoords?.lat ?? null,
    p_lng: ajmerCoords?.lng ?? null,
  });
  const ajmerStop = ajmerInsert.data.stop as RouteStop;

  // Fetch Udaipur stop to enrich arrival/notes
  const { data: stopsList } = await supabase
    .from('route_stops')
    .select('*')
    .eq('trip_id', trip.id)
    .is('deleted_at', null)
    .order('order_index', { ascending: true });
  const udaipurStop = (stopsList ?? []).find((s) => s.name === 'Udaipur') as RouteStop | undefined;
  if (udaipurStop) {
    await supabase.rpc('rpc_update_route_stop', {
      p_trip_id: trip.id,
      p_join_code: joinCode,
      p_actor_member_id: aman.id,
      p_stop_id: udaipurStop.id,
      p_arrival_at: '2026-12-09T14:30',
      p_departure_at: '2026-12-10T18:00',
      p_duration_hours: 27.5,
      p_notes: 'City of Lakes: Lake Pichola boat ride, City Palace & farewell dinner',
    });
  }

  // Expenses matching Section 9 + exact/partial splits
  const expSpecs = [
    {
      title: 'Jaipur Heritage Hotel Booking',
      amountMinor: 900000, // ₹9,000
      category: 'stay',
      date: '2026-12-05',
      time: '10:00',
      at: '2026-12-05T10:00:00Z',
      paidBy: aman,
      splitType: 'equal' as const,
      selected: [aman.id, riya.id, karan.id],
      isUpfrontFixed: true,
      stopId: jaipurStop.id,
      notes: 'Upfront fixed hotel reservation for 2 nights (before Neha joined)',
    },
    {
      title: 'Jaipur Rooftop Dinner (Chokhi Haveli)',
      amountMinor: 240000, // ₹2,400
      category: 'food',
      date: '2026-12-06',
      time: '20:30',
      at: '2026-12-06T20:30:00Z',
      paidBy: riya,
      splitType: 'equal' as const,
      selected: [aman.id, riya.id, karan.id],
      isUpfrontFixed: false,
      stopId: jaipurStop.id,
      notes: 'Day 2 group dinner — Neha joined on Day 4 so not charged',
    },
    {
      title: 'Ajmer Stopover Chai & Kachori',
      amountMinor: 90000, // ₹900
      category: 'food',
      date: '2026-12-07',
      time: '13:15',
      at: '2026-12-07T13:15:00Z',
      paidBy: karan,
      splitType: 'equal' as const,
      selected: [aman.id, riya.id, karan.id],
      isUpfrontFixed: false,
      stopId: ajmerStop.id,
      notes: 'Quick lunch stop in Ajmer on Day 3',
    },
    {
      title: 'Pushkar Scooter Rental (4 Riders)',
      amountMinor: 120000, // ₹1,200
      category: 'transport',
      date: '2026-12-08',
      time: '11:30',
      at: '2026-12-08T11:30:00Z',
      paidBy: karan,
      splitType: 'equal' as const,
      selected: [aman.id, riya.id, karan.id, neha.id],
      isUpfrontFixed: false,
      stopId: pushkarStop.id,
      notes: 'Day 4 local scooters — Neha joined and is included from Day 4 onward',
    },
    {
      title: 'Udaipur Lake Pichola Boat & Palace Tickets',
      amountMinor: 320000, // ₹3,200
      category: 'activities',
      date: '2026-12-09',
      time: '16:00',
      at: '2026-12-09T16:00:00Z',
      paidBy: neha,
      splitType: 'exact' as const,
      selected: [aman.id, riya.id, karan.id, neha.id],
      exactShares: {
        [aman.id]: 90000,
        [riya.id]: 90000,
        [karan.id]: 70000,
        [neha.id]: 70000,
      },
      isUpfrontFixed: false,
      stopId: udaipurStop?.id ?? null,
      notes: 'Exact split: Aman & Riya booked sunset deck seats (₹900 each), Karan & Neha standard (₹700 each)',
    },
    {
      title: 'Bapu Bazaar Handicrafts (Riya & Neha only)',
      amountMinor: 180000, // ₹1,800
      category: 'shopping',
      date: '2026-12-09',
      time: '18:45',
      at: '2026-12-09T18:45:00Z',
      paidBy: riya,
      splitType: 'equal' as const,
      selected: [riya.id, neha.id],
      isUpfrontFixed: false,
      stopId: udaipurStop?.id ?? null,
      notes: 'Partial split among only Riya and Neha',
    },
  ];

  for (const spec of expSpecs) {
    const validatedSplits = buildAndValidateSplits({
      amountMinor: spec.amountMinor,
      splitType: spec.splitType,
      paidByMemberId: spec.paidBy.id,
      selectedMemberIds: spec.selected,
      exactSharesByMemberId: spec.exactShares,
      members,
      expenseDate: spec.date,
      expenseAtIso: spec.at,
      hasExplicitTime: true,
      actorRole: spec.paidBy.role,
      seedKey: spec.title,
    });

    await supabase.rpc('rpc_upsert_expense', {
      p_trip_id: trip.id,
      p_join_code: joinCode,
      p_actor_member_id: spec.paidBy.id,
      p_expense_id: null,
      p_expected_version: null,
      p_title: spec.title,
      p_amount_minor: spec.amountMinor,
      p_currency: 'INR',
      p_category: spec.category,
      p_expense_date: spec.date,
      p_expense_time: spec.time,
      p_expense_at: spec.at,
      p_paid_by_member_id: spec.paidBy.id,
      p_split_type: spec.splitType,
      p_is_upfront_fixed: spec.isUpfrontFixed,
      p_stop_id: spec.stopId,
      p_notes: spec.notes,
      p_splits: validatedSplits,
    });
  }

  const finalSnapshot = await getTripSnapshotByCode(joinCode);
  if (!finalSnapshot) throw new Error('Failed to load seeded trip');
  return finalSnapshot;
}
