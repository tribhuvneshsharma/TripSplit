import type {
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  MemberRole,
  SettlementPayment,
  Trip,
  TripMember,
} from './types';
import { computeRawPairwiseDebts, simplifyDebts, type SimplifiedTransfer } from './settlement';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'stay',
  'food',
  'transport',
  'activities',
  'shopping',
  'other',
];

export interface MemberEligibility {
  memberId: string;
  eligible: boolean;
  reason: 'eligible' | 'joined_later' | 'left_earlier';
  detail: string;
}

export interface ComputedMemberBalance {
  member: TripMember;
  paidMinor: number;
  consumedMinor: number;
  netMinor: number; // positive = owed money, negative = owes money
  upfrontPaidMinor: number;
  expenseCountPaid: number;
  expenseCountSplit: number;
}

export interface CategorySummary {
  category: ExpenseCategory;
  totalMinor: number;
  percentage: number;
  count: number;
}

export interface DailySpendPoint {
  date: string; // YYYY-MM-DD
  label: string;
  dayNumber: number | null;
  totalMinor: number;
  cumulativeMinor: number;
  expenseCount: number;
  events: string[];
}

export interface TripAnalytics {
  totalSpendMinor: number;
  perPersonAverageMinor: number;
  activeMemberCount: number;
  totalMemberCount: number;
  memberBalances: ComputedMemberBalance[];
  invariantCheckSum: number;
  categoryBreakdown: CategorySummary[];
  dailyTrend: DailySpendPoint[];
  rawPairwiseDebts: SimplifiedTransfer[];
  simplifiedTransfers: (SimplifiedTransfer & { isSettled: boolean; settledAt: string | null })[];
  unsimplifiedEdgeCount: number;
  simplifiedEdgeCount: number;
}

/**
 * Location-agnostic date/time eligibility rule for late joiners & early leavers.
 * - Calendar date comparison uses YYYY-MM-DD lexical order (no local timezone drift).
 * - If `hasExplicitTime` is true and dates match, exact UTC instants (`expenseAt` vs `joinedAt`/`leftAt`) break ties.
 * - If a member left on the same day and `expenseAt > leftAt` (when `hasExplicitTime` or created after exit), excluded.
 */
export function evaluateMemberEligibility(
  member: TripMember,
  expenseDate: string,
  expenseAtIso?: string | null,
  hasExplicitTime = false
): MemberEligibility {
  const joinedDate = member.joined_date;
  const leftDate = member.left_date;

  if (expenseDate < joinedDate) {
    return {
      memberId: member.id,
      eligible: false,
      reason: 'joined_later',
      detail: `Joined on ${joinedDate}`,
    };
  }

  if (expenseDate === joinedDate && hasExplicitTime && expenseAtIso && member.joined_at) {
    const expMs = Date.parse(expenseAtIso);
    const joinMs = Date.parse(member.joined_at);
    if (Number.isFinite(expMs) && Number.isFinite(joinMs) && expMs < joinMs) {
      return {
        memberId: member.id,
        eligible: false,
        reason: 'joined_later',
        detail: `Joined later on ${joinedDate}`,
      };
    }
  }

  if (leftDate) {
    if (expenseDate > leftDate) {
      return {
        memberId: member.id,
        eligible: false,
        reason: 'left_earlier',
        detail: `Left on ${leftDate}`,
      };
    }

    if (expenseDate === leftDate) {
      if (expenseAtIso && member.left_at) {
        const expMs = Date.parse(expenseAtIso);
        const leftMs = Date.parse(member.left_at);
        if (Number.isFinite(expMs) && Number.isFinite(leftMs) && expMs > leftMs) {
          return {
            memberId: member.id,
            eligible: false,
            reason: 'left_earlier',
            detail: `Left earlier on ${leftDate}`,
          };
        }
      } else if (!hasExplicitTime && member.status === 'left') {
        return {
          memberId: member.id,
          eligible: false,
          reason: 'left_earlier',
          detail: `Left on ${leftDate}`,
        };
      }
    }
  }

  return {
    memberId: member.id,
    eligible: true,
    reason: 'eligible',
    detail: member.status === 'left' ? `Active on ${expenseDate} (left ${leftDate})` : 'Active',
  };
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Splits `amountMinor` equally among `participantIds` in exact integer minor units.
 * Remainder minor units (0..n-1) are distributed deterministically so `sum(shares) === amountMinor` always.
 */
export function computeEqualSplits(
  amountMinor: number,
  participantIds: string[],
  paidByMemberId: string,
  seedKey = ''
): { memberId: string; shareMinor: number }[] {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Expense amount must be a positive integer in minor units');
  }
  const uniqueIds = Array.from(new Set(participantIds));
  if (uniqueIds.length === 0) {
    throw new Error('At least one participant is required');
  }

  const n = uniqueIds.length;
  const base = Math.floor(amountMinor / n);
  const remainder = amountMinor % n;

  // Deterministic ordering: non-payers first, rotated by seed hash so no single person eats every remainder
  const sorted = [...uniqueIds].sort((a, b) => a.localeCompare(b));
  const nonPayers = sorted.filter((id) => id !== paidByMemberId);
  const hasPayer = sorted.includes(paidByMemberId);
  const ordered = hasPayer ? [...nonPayers, paidByMemberId] : sorted;

  const offset = seedKey ? stableHash(seedKey) % n : 0;
  const rotated = [...ordered.slice(offset), ...ordered.slice(0, offset)];

  const shareMap = new Map<string, number>();
  rotated.forEach((id, idx) => {
    shareMap.set(id, base + (idx < remainder ? 1 : 0));
  });

  const result = uniqueIds.map((memberId) => ({
    memberId,
    shareMinor: shareMap.get(memberId) ?? base,
  }));

  const sum = result.reduce((acc, row) => acc + row.shareMinor, 0);
  if (sum !== amountMinor) {
    throw new Error(`Invariant failure: split sum ${sum} !== ${amountMinor}`);
  }

  return result;
}

export interface SplitValidationInput {
  amountMinor: number;
  splitType: 'equal' | 'exact';
  paidByMemberId: string;
  selectedMemberIds: string[];
  exactSharesByMemberId?: Record<string, number>;
  members: TripMember[];
  expenseDate: string;
  expenseAtIso?: string | null;
  hasExplicitTime?: boolean;
  actorRole: MemberRole;
  seedKey?: string;
}

export interface ValidatedSplitRow {
  member_id: string;
  share_minor: number;
  is_admin_override: boolean;
}

/**
 * Validates and builds final deterministic splits for an expense, enforcing:
 * - Payer belongs to trip
 * - Exact sum === amountMinor
 * - Out-of-window (late joiner / early leaver) inclusion requires Admin role & records `is_admin_override`
 */
export function buildAndValidateSplits(input: SplitValidationInput): ValidatedSplitRow[] {
  const memberById = new Map(input.members.map((m) => [m.id, m]));
  if (!memberById.has(input.paidByMemberId)) {
    throw new Error('Selected payer does not belong to this trip');
  }

  const uniqueSelected = Array.from(new Set(input.selectedMemberIds));
  if (uniqueSelected.length === 0) {
    throw new Error('Select at least one person to split this expense with');
  }

  for (const id of uniqueSelected) {
    if (!memberById.has(id)) {
      throw new Error('One or more selected participants do not belong to this trip');
    }
  }

  const overrides = new Map<string, boolean>();
  for (const id of uniqueSelected) {
    const member = memberById.get(id)!;
    const elig = evaluateMemberEligibility(
      member,
      input.expenseDate,
      input.expenseAtIso,
      Boolean(input.hasExplicitTime)
    );
    if (!elig.eligible) {
      if (input.actorRole !== 'admin') {
        throw new Error(
          `${member.name} is ineligible for ${input.expenseDate} (${elig.detail}). Only a Trip Admin can explicitly include them.`
        );
      }
      overrides.set(id, true);
    } else {
      overrides.set(id, false);
    }
  }

  if (input.splitType === 'equal') {
    const equalRows = computeEqualSplits(
      input.amountMinor,
      uniqueSelected,
      input.paidByMemberId,
      input.seedKey
    );
    return equalRows.map((row) => ({
      member_id: row.memberId,
      share_minor: row.shareMinor,
      is_admin_override: overrides.get(row.memberId) ?? false,
    }));
  }

  // Exact split validation
  const sharesMap = input.exactSharesByMemberId ?? {};
  const rows: ValidatedSplitRow[] = [];
  let sum = 0;
  for (const id of uniqueSelected) {
    const share = sharesMap[id] ?? 0;
    if (!Number.isSafeInteger(share) || share < 0) {
      throw new Error('Exact split amounts must be non-negative integer minor units');
    }
    sum += share;
    rows.push({
      member_id: id,
      share_minor: share,
      is_admin_override: overrides.get(id) ?? false,
    });
  }

  if (sum !== input.amountMinor) {
    throw new Error(
      `Exact split total (${sum}) does not match expense total (${input.amountMinor})`
    );
  }

  return rows;
}

function enumerateDateRange(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return result;

  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  let guard = 0;
  while (cursor.getTime() <= end.getTime() && guard < 180) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return result;
}

function diffDays(baseDate: string, targetDate: string): number {
  const [by, bm, bd] = baseDate.split('-').map(Number);
  const [ty, tm, td] = targetDate.split('-').map(Number);
  const b = Date.UTC(by, bm - 1, bd);
  const t = Date.UTC(ty, tm - 1, td);
  return Math.round((t - b) / 86400000);
}

/**
 * Computes live balances, category analytics, daily trend, and minimized settlements.
 * Supports optional `asOfDate` to inspect running balances at any intermediate day of the trip.
 */
export function computeTripAnalytics(
  trip: Trip,
  members: TripMember[],
  expenses: Expense[],
  splits: ExpenseSplit[],
  settlements: SettlementPayment[] = [],
  options?: { asOfDate?: string | null }
): TripAnalytics {
  const activeSplits = splits.filter((s) => s.is_active !== false);
  const filteredExpenses = expenses.filter((e) => {
    if (e.deleted_at) return false;
    if (options?.asOfDate && e.expense_date > options.asOfDate) return false;
    return true;
  });

  const validExpenseIds = new Set(filteredExpenses.map((e) => e.id));
  const splitsByExpense = new Map<string, ExpenseSplit[]>();
  for (const s of activeSplits) {
    if (!validExpenseIds.has(s.expense_id)) continue;
    const list = splitsByExpense.get(s.expense_id) ?? [];
    list.push(s);
    splitsByExpense.set(s.expense_id, list);
  }

  const paidMap = new Map<string, number>();
  const upfrontPaidMap = new Map<string, number>();
  const consumedMap = new Map<string, number>();
  const countPaidMap = new Map<string, number>();
  const countSplitMap = new Map<string, number>();

  for (const m of members) {
    paidMap.set(m.id, 0);
    upfrontPaidMap.set(m.id, 0);
    consumedMap.set(m.id, 0);
    countPaidMap.set(m.id, 0);
    countSplitMap.set(m.id, 0);
  }

  let totalSpendMinor = 0;
  const catTotals = new Map<ExpenseCategory, { totalMinor: number; count: number }>();
  for (const c of EXPENSE_CATEGORIES) {
    catTotals.set(c, { totalMinor: 0, count: 0 });
  }

  const dayTotals = new Map<string, { totalMinor: number; count: number }>();

  for (const exp of filteredExpenses) {
    totalSpendMinor += exp.amount_minor;
    paidMap.set(exp.paid_by_member_id, (paidMap.get(exp.paid_by_member_id) ?? 0) + exp.amount_minor);
    countPaidMap.set(exp.paid_by_member_id, (countPaidMap.get(exp.paid_by_member_id) ?? 0) + 1);
    if (exp.is_upfront_fixed) {
      upfrontPaidMap.set(
        exp.paid_by_member_id,
        (upfrontPaidMap.get(exp.paid_by_member_id) ?? 0) + exp.amount_minor
      );
    }

    const cat = catTotals.get(exp.category) ?? { totalMinor: 0, count: 0 };
    cat.totalMinor += exp.amount_minor;
    cat.count += 1;
    catTotals.set(exp.category, cat);

    const day = dayTotals.get(exp.expense_date) ?? { totalMinor: 0, count: 0 };
    day.totalMinor += exp.amount_minor;
    day.count += 1;
    dayTotals.set(exp.expense_date, day);

    const expSplits = splitsByExpense.get(exp.id) ?? [];
    for (const sp of expSplits) {
      consumedMap.set(sp.member_id, (consumedMap.get(sp.member_id) ?? 0) + sp.share_minor);
      if (sp.share_minor > 0) {
        countSplitMap.set(sp.member_id, (countSplitMap.get(sp.member_id) ?? 0) + 1);
      }
    }
  }

  const memberBalances: ComputedMemberBalance[] = members.map((member) => {
    const paidMinor = paidMap.get(member.id) ?? 0;
    const consumedMinor = consumedMap.get(member.id) ?? 0;
    return {
      member,
      paidMinor,
      consumedMinor,
      netMinor: paidMinor - consumedMinor,
      upfrontPaidMinor: upfrontPaidMap.get(member.id) ?? 0,
      expenseCountPaid: countPaidMap.get(member.id) ?? 0,
      expenseCountSplit: countSplitMap.get(member.id) ?? 0,
    };
  });

  const invariantCheckSum = memberBalances.reduce((acc, b) => acc + b.netMinor, 0);
  const activeMembers = members.filter((m) => m.status === 'active');
  const denom = members.length || 1;
  const perPersonAverageMinor = Math.round(totalSpendMinor / denom);

  const categoryBreakdown: CategorySummary[] = EXPENSE_CATEGORIES.map((category) => {
    const entry = catTotals.get(category) ?? { totalMinor: 0, count: 0 };
    return {
      category,
      totalMinor: entry.totalMinor,
      percentage: totalSpendMinor > 0 ? Number(((entry.totalMinor / totalSpendMinor) * 100).toFixed(1)) : 0,
      count: entry.count,
    };
  }).sort((a, b) => b.totalMinor - a.totalMinor);

  // Daily trend covering trip window + any upfront/extra dates
  const allDatesSet = new Set<string>(enumerateDateRange(trip.start_date, trip.end_date));
  for (const d of dayTotals.keys()) allDatesSet.add(d);
  for (const m of members) {
    if (m.joined_date >= trip.start_date && m.joined_date <= trip.end_date) {
      allDatesSet.add(m.joined_date);
    }
    if (m.left_date && m.left_date >= trip.start_date && m.left_date <= trip.end_date) {
      allDatesSet.add(m.left_date);
    }
  }

  const sortedDates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
  let cumulative = 0;
  const dailyTrend: DailySpendPoint[] = sortedDates.map((date) => {
    const entry = dayTotals.get(date) ?? { totalMinor: 0, count: 0 };
    cumulative += entry.totalMinor;
    const delta = diffDays(trip.start_date, date);
    const dayNumber = delta >= 0 ? delta + 1 : null;
    const events: string[] = [];
    for (const m of members) {
      if (m.joined_date === date && m.joined_date > trip.start_date && m.role !== 'admin') {
        events.push(`${m.name} joined`);
      }
      if (m.left_date === date) {
        events.push(`${m.name} left`);
      }
    }
    return {
      date,
      label: dayNumber ? `Day ${dayNumber}` : `Pre-trip`,
      dayNumber,
      totalMinor: entry.totalMinor,
      cumulativeMinor: cumulative,
      expenseCount: entry.count,
      events,
    };
  });

  const rawPairwiseDebts = computeRawPairwiseDebts(filteredExpenses, splitsByExpense);
  const simplified = simplifyDebts(
    memberBalances.map((b) => ({ memberId: b.member.id, netMinor: b.netMinor }))
  );

  const settledMap = new Map<string, SettlementPayment>();
  for (const st of settlements) {
    settledMap.set(`${st.from_member_id}::${st.to_member_id}`, st);
  }

  const simplifiedTransfers = simplified.map((t) => {
    const match = settledMap.get(`${t.fromMemberId}::${t.toMemberId}`);
    const isSettled = Boolean(match && match.is_settled && match.amount_minor === t.amountMinor);
    return {
      ...t,
      isSettled,
      settledAt: isSettled ? match?.settled_at ?? null : null,
    };
  });

  return {
    totalSpendMinor,
    perPersonAverageMinor,
    activeMemberCount: activeMembers.length,
    totalMemberCount: members.length,
    memberBalances,
    invariantCheckSum,
    categoryBreakdown,
    dailyTrend,
    rawPairwiseDebts,
    simplifiedTransfers,
    unsimplifiedEdgeCount: rawPairwiseDebts.length,
    simplifiedEdgeCount: simplifiedTransfers.length,
  };
}
