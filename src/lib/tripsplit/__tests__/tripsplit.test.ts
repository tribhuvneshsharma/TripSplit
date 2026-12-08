import { describe, expect, it } from 'vitest';
import {
  convertMinorDeterministic,
  formatMinor,
  parseMajorToMinor,
} from '../currency';
import {
  buildAndValidateSplits,
  computeEqualSplits,
  computeTripAnalytics,
  evaluateMemberEligibility,
} from '../split-engine';
import { addDaysLocalIso, formatUtcDateTime, formatUtcTime } from '../date-utils';
import { simplifyDebts } from '../settlement';
import type { Expense, ExpenseSplit, Trip, TripMember } from '../types';

const makeTrip = (overrides?: Partial<Trip>): Trip => ({
  id: 'trip-1',
  join_code: 'RAJ2026',
  name: 'Rajasthan Trip',
  origin: 'Delhi',
  destination: 'Udaipur',
  start_date: '2026-12-05',
  end_date: '2026-12-10',
  base_currency: 'INR',
  status: 'active',
  closed_at: null,
  route_version: 1,
  is_demo: false,
  created_at: '2026-12-05T08:00:00Z',
  updated_at: '2026-12-05T08:00:00Z',
  ...overrides,
});

const makeMember = (overrides: Partial<TripMember> & { id: string; name: string }): TripMember => ({
  trip_id: 'trip-1',
  role: 'member',
  status: 'active',
  avatar_color: '#0f766e',
  joined_at: '2026-12-05T08:00:00Z',
  joined_date: '2026-12-05',
  left_at: null,
  left_date: null,
  created_at: '2026-12-05T08:00:00Z',
  updated_at: '2026-12-05T08:00:00Z',
  ...overrides,
});

describe('Currency & Exact Integer Minor Units', () => {
  it('parses major decimal strings cleanly without floating point drift', () => {
    expect(parseMajorToMinor('19.99', 'INR')).toBe(1999);
    expect(parseMajorToMinor('9,000', 'INR')).toBe(900000);
    expect(parseMajorToMinor('2400.5', 'INR')).toBe(240050);
    expect(parseMajorToMinor('1000', 'JPY')).toBe(1000);
    expect(() => parseMajorToMinor('100.5', 'JPY')).toThrow();
    expect(() => parseMajorToMinor('10.123', 'INR')).toThrow();
  });

  it('converts foreign currencies deterministically with locked rate', () => {
    const minorInr = convertMinorDeterministic(10000, 'USD', 'INR', 84.5); // $100 -> ₹8,450
    expect(minorInr).toBe(845000);
  });

  it('formats signed balances accurately', () => {
    expect(formatMinor(490000, 'INR', { signed: true })).toContain('+');
    expect(formatMinor(-170000, 'INR')).toContain('-');
  });
});

describe('Rounding & Split Engine', () => {
  it('handles uneven division so split sums match total exactly', () => {
    const s1 = computeEqualSplits(10000, ['m1', 'm2', 'm3'], 'm1', 'exp-1');
    expect(s1.reduce((a, r) => a + r.shareMinor, 0)).toBe(10000);
    expect(s1.map((r) => r.shareMinor).sort((a, b) => a - b)).toEqual([3333, 3333, 3334]);

    const s2 = computeEqualSplits(5, ['a', 'b', 'c'], 'a', 'exp-2');
    expect(s2.reduce((a, r) => a + r.shareMinor, 0)).toBe(5);
    expect(s2.map((r) => r.shareMinor).sort((a, b) => a - b)).toEqual([1, 2, 2]);
  });

  it('enforces exact split totals down to the last minor unit', () => {
    const members = [
      makeMember({ id: 'm1', name: 'Aman', role: 'admin' }),
      makeMember({ id: 'm2', name: 'Riya' }),
    ];

    expect(() =>
      buildAndValidateSplits({
        amountMinor: 10000,
        splitType: 'exact',
        paidByMemberId: 'm1',
        selectedMemberIds: ['m1', 'm2'],
        exactSharesByMemberId: { m1: 6000, m2: 3999 },
        members,
        expenseDate: '2026-12-06',
        actorRole: 'member',
      })
    ).toThrow(/does not match/);

    const valid = buildAndValidateSplits({
      amountMinor: 10000,
      splitType: 'exact',
      paidByMemberId: 'm1',
      selectedMemberIds: ['m1', 'm2'],
      exactSharesByMemberId: { m1: 6001, m2: 3999 },
      members,
      expenseDate: '2026-12-06',
      actorRole: 'member',
    });
    expect(valid.reduce((a, r) => a + r.share_minor, 0)).toBe(10000);
  });
});

describe('Late Joiner & Early Leaver Eligibility Rules', () => {
  const aman = makeMember({ id: 'aman', name: 'Aman', role: 'admin', joined_date: '2026-12-05' });
  const neha = makeMember({
    id: 'neha',
    name: 'Neha',
    joined_date: '2026-12-08',
    joined_at: '2026-12-08T10:00:00Z',
  });
  const karan = makeMember({
    id: 'karan',
    name: 'Karan',
    status: 'left',
    joined_date: '2026-12-05',
    left_date: '2026-12-09',
    left_at: '2026-12-09T14:00:00Z',
  });

  it('excludes late joiner before join date and allows Admin explicit override only', () => {
    const eligBefore = evaluateMemberEligibility(neha, '2026-12-06');
    expect(eligBefore.eligible).toBe(false);
    expect(eligBefore.reason).toBe('joined_later');

    // Non-admin member cannot force-include late joiner in earlier expense
    expect(() =>
      buildAndValidateSplits({
        amountMinor: 20000,
        splitType: 'equal',
        paidByMemberId: 'aman',
        selectedMemberIds: ['aman', 'neha'],
        members: [aman, neha],
        expenseDate: '2026-12-06',
        actorRole: 'member',
      })
    ).toThrow(/Only a Trip Admin/);

    // Admin CAN explicitly include late joiner in earlier expense
    const adminSplits = buildAndValidateSplits({
      amountMinor: 20000,
      splitType: 'equal',
      paidByMemberId: 'aman',
      selectedMemberIds: ['aman', 'neha'],
      members: [aman, neha],
      expenseDate: '2026-12-06',
      actorRole: 'admin',
    });
    expect(adminSplits.find((s) => s.member_id === 'neha')?.is_admin_override).toBe(true);
    expect(adminSplits.find((s) => s.member_id === 'aman')?.is_admin_override).toBe(false);
  });

  it('handles same-day explicit time for joiners and early leavers', () => {
    expect(
      evaluateMemberEligibility(neha, '2026-12-08', '2026-12-08T08:00:00Z', true).eligible
    ).toBe(false);
    expect(
      evaluateMemberEligibility(neha, '2026-12-08', '2026-12-08T12:00:00Z', true).eligible
    ).toBe(true);
    // Date-only expense on join day includes joiner
    expect(evaluateMemberEligibility(neha, '2026-12-08', null, false).eligible).toBe(true);

    // Early leaver excluded after exit timestamp or exit date (even without explicit time on leave date)
    expect(
      evaluateMemberEligibility(karan, '2026-12-09', '2026-12-09T11:00:00Z', true).eligible
    ).toBe(true);
    expect(
      evaluateMemberEligibility(karan, '2026-12-09', '2026-12-09T16:00:00Z', false).eligible
    ).toBe(false);
    expect(evaluateMemberEligibility(karan, '2026-12-09', null, false).eligible).toBe(false);
    expect(evaluateMemberEligibility(karan, '2026-12-10').eligible).toBe(false);
  });
});

describe('Debt Simplification & Circular Debts', () => {
  it('eliminates pure circular debts A -> B -> C -> A down to 0 transfers', () => {
    const res = simplifyDebts([
      { memberId: 'A', netMinor: 0 },
      { memberId: 'B', netMinor: 0 },
      { memberId: 'C', netMinor: 0 },
    ]);
    expect(res).toEqual([]);
  });

  it('simplifies partial circular debts A->B 500, B->C 500, C->A 200 to 1 transfer', () => {
    // A: paid 200, consumed 500 = -300; B: paid 500, consumed 500 = 0; C: paid 500, consumed 200 = +300
    const res = simplifyDebts([
      { memberId: 'A', netMinor: -30000 },
      { memberId: 'B', netMinor: 0 },
      { memberId: 'C', netMinor: 30000 },
    ]);
    expect(res).toEqual([{ fromMemberId: 'A', toMemberId: 'C', amountMinor: 30000 }]);
  });

  it('finds exact minimal subset pairs (2 transfers instead of 3)', () => {
    const res = simplifyDebts([
      { memberId: 'A', netMinor: -10000 },
      { memberId: 'B', netMinor: -20000 },
      { memberId: 'C', netMinor: 10000 },
      { memberId: 'D', netMinor: 20000 },
    ]);
    expect(res).toHaveLength(2);
    expect(res).toContainEqual({ fromMemberId: 'A', toMemberId: 'C', amountMinor: 10000 });
    expect(res).toContainEqual({ fromMemberId: 'B', toMemberId: 'D', amountMinor: 20000 });
  });
});

describe('End-to-End Rajasthan Trip Scenario (Section 9)', () => {
  it('computes exact balances, analytics, and minimal settlement with late joiner Neha', () => {
    const trip = makeTrip();
    const aman = makeMember({ id: 'aman', name: 'Aman', role: 'admin', joined_date: '2026-12-05' });
    const riya = makeMember({ id: 'riya', name: 'Riya', joined_date: '2026-12-05' });
    const karan = makeMember({ id: 'karan', name: 'Karan', joined_date: '2026-12-05' });
    const neha = makeMember({ id: 'neha', name: 'Neha', joined_date: '2026-12-08' });
    const members = [aman, riya, karan, neha];

    // 1. Aman adds Jaipur hotel booking (₹9,000) upfront fixed cost shared by Aman, Riya, Karan
    const hotelSplits = buildAndValidateSplits({
      amountMinor: 900000,
      splitType: 'equal',
      paidByMemberId: 'aman',
      selectedMemberIds: ['aman', 'riya', 'karan'],
      members,
      expenseDate: '2026-12-05',
      actorRole: 'admin',
    });

    // 2. Riya pays ₹2,400 dinner on Day 2 (2026-12-06) split among Aman, Riya, Karan
    const dinnerSplits = buildAndValidateSplits({
      amountMinor: 240000,
      splitType: 'equal',
      paidByMemberId: 'riya',
      selectedMemberIds: ['aman', 'riya', 'karan'],
      members,
      expenseDate: '2026-12-06',
      actorRole: 'member',
    });

    // 3. Day 4 (2026-12-08): Neha joins; Karan pays ₹1,200 scooter split among all 4
    const scooterSplits = buildAndValidateSplits({
      amountMinor: 120000,
      splitType: 'equal',
      paidByMemberId: 'karan',
      selectedMemberIds: ['aman', 'riya', 'karan', 'neha'],
      members,
      expenseDate: '2026-12-08',
      actorRole: 'member',
    });

    const expenses: Expense[] = [
      {
        id: 'e1',
        trip_id: trip.id,
        title: 'Jaipur Heritage Hotel Booking',
        amount_minor: 900000,
        currency: 'INR',
        original_amount_minor: null,
        original_currency: null,
        fx_rate: null,
        category: 'stay',
        expense_date: '2026-12-05',
        expense_time: null,
        expense_at: '2026-12-05T10:00:00Z',
        paid_by_member_id: 'aman',
        split_type: 'equal',
        is_upfront_fixed: true,
        stop_id: null,
        notes: 'Upfront hotel booking',
        created_by_member_id: 'aman',
        version: 1,
        created_at: '2026-12-05T10:00:00Z',
        updated_at: '2026-12-05T10:00:00Z',
      },
      {
        id: 'e2',
        trip_id: trip.id,
        title: 'Jaipur Rooftop Dinner',
        amount_minor: 240000,
        currency: 'INR',
        original_amount_minor: null,
        original_currency: null,
        fx_rate: null,
        category: 'food',
        expense_date: '2026-12-06',
        expense_time: '20:30',
        expense_at: '2026-12-06T20:30:00Z',
        paid_by_member_id: 'riya',
        split_type: 'equal',
        is_upfront_fixed: false,
        stop_id: null,
        notes: '',
        created_by_member_id: 'riya',
        version: 1,
        created_at: '2026-12-06T20:30:00Z',
        updated_at: '2026-12-06T20:30:00Z',
      },
      {
        id: 'e3',
        trip_id: trip.id,
        title: 'Pushkar Scooter Rental',
        amount_minor: 120000,
        currency: 'INR',
        original_amount_minor: null,
        original_currency: null,
        fx_rate: null,
        category: 'transport',
        expense_date: '2026-12-08',
        expense_time: '11:00',
        expense_at: '2026-12-08T11:00:00Z',
        paid_by_member_id: 'karan',
        split_type: 'equal',
        is_upfront_fixed: false,
        stop_id: null,
        notes: '',
        created_by_member_id: 'karan',
        version: 1,
        created_at: '2026-12-08T11:00:00Z',
        updated_at: '2026-12-08T11:00:00Z',
      },
    ];

    const splits: ExpenseSplit[] = [
      ...hotelSplits.map((s, idx) => ({ id: `h-${idx}`, expense_id: 'e1', trip_id: trip.id, ...s, created_at: '' })),
      ...dinnerSplits.map((s, idx) => ({ id: `d-${idx}`, expense_id: 'e2', trip_id: trip.id, ...s, created_at: '' })),
      ...scooterSplits.map((s, idx) => ({ id: `s-${idx}`, expense_id: 'e3', trip_id: trip.id, ...s, created_at: '' })),
    ];

    const analytics = computeTripAnalytics(trip, members, expenses, splits);

    expect(analytics.totalSpendMinor).toBe(1260000); // ₹12,600
    expect(analytics.invariantCheckSum).toBe(0);

    const byId = new Map(analytics.memberBalances.map((b) => [b.member.id, b]));
    // Aman: paid 9000, consumed 3000 + 800 + 300 = 4100 -> net +4900
    expect(byId.get('aman')?.netMinor).toBe(490000);
    // Riya: paid 2400, consumed 3000 + 800 + 300 = 4100 -> net -1700
    expect(byId.get('riya')?.netMinor).toBe(-170000);
    // Karan: paid 1200, consumed 3000 + 800 + 300 = 4100 -> net -2900
    expect(byId.get('karan')?.netMinor).toBe(-290000);
    // Neha: paid 0, consumed 300 -> net -300 (never charged for Day 1 hotel or Day 2 dinner)
    expect(byId.get('neha')?.consumedMinor).toBe(30000);
    expect(byId.get('neha')?.netMinor).toBe(-30000);

    // 7 raw pairwise debt edges collapsed to 3 minimal settlements
    expect(analytics.unsimplifiedEdgeCount).toBe(7);
    expect(analytics.simplifiedEdgeCount).toBe(3);
    expect(analytics.simplifiedTransfers).toEqual([
      expect.objectContaining({ fromMemberId: 'karan', toMemberId: 'aman', amountMinor: 290000 }),
      expect.objectContaining({ fromMemberId: 'riya', toMemberId: 'aman', amountMinor: 170000 }),
      expect.objectContaining({ fromMemberId: 'neha', toMemberId: 'aman', amountMinor: 30000 }),
    ]);
    // Mid-trip join milestone appears on Day 4 only
    const day4 = analytics.dailyTrend.find((d) => d.date === '2026-12-08');
    const day1 = analytics.dailyTrend.find((d) => d.date === '2026-12-05');
    expect(day4?.events).toContain('Neha joined');
    expect(day1?.events).toEqual([]);
  });

  it('adds calendar days cleanly and formats UTC timestamps deterministically', () => {
    expect(addDaysLocalIso('2026-12-29', 5)).toBe('2027-01-03');
    expect(formatUtcTime('2026-12-08T10:30:00Z')).toBe('10:30 UTC');
    expect(formatUtcDateTime('2026-12-10T18:05:00Z')).toBe('2026-12-10 18:05 UTC');
  });
});
