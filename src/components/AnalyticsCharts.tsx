'use client';

import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  Lock,
  Printer,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import { formatMinor, minorToInputString } from '@/lib/tripsplit/currency';
import { formatUtcDateTime } from '@/lib/tripsplit/date-utils';
import type { TripAnalytics } from '@/lib/tripsplit/split-engine';
import type { Expense, ExpenseSplit, Trip, TripMember } from '@/lib/tripsplit/types';
import { CATEGORY_META, CategoryGlyph } from './TravelModeIcon';

interface AnalyticsChartsProps {
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  analytics: TripAnalytics;
  actorMember: TripMember | null;
  onToggleSettled: (
    fromMemberId: string,
    toMemberId: string,
    amountMinor: number,
    isSettled: boolean
  ) => Promise<void>;
  onCloseTrip: () => void;
  onReopenTrip: () => void;
}

export function AnalyticsCharts({
  trip,
  members,
  expenses,
  splits,
  analytics,
  actorMember,
  onToggleSettled,
  onCloseTrip,
  onReopenTrip,
}: AnalyticsChartsProps) {
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const isClosed = trip.status === 'closed';
  const isAdmin = actorMember?.role === 'admin';

  // Build SVG Donut arcs
  const nonZeroCats = analytics.categoryBreakdown.filter((c) => c.totalMinor > 0);
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;

  const maxDayTotal = Math.max(1, ...analytics.dailyTrend.map((d) => d.totalMinor));
  const maxPersonBar = Math.max(
    1,
    ...analytics.memberBalances.flatMap((b) => [b.paidMinor, b.consumedMinor])
  );

  const handleExportCsv = () => {
    const activeSplits = splits.filter((s) => s.is_active !== false);
    const splitsByExp = new Map<string, ExpenseSplit[]>();
    for (const s of activeSplits) {
      const list = splitsByExp.get(s.expense_id) ?? [];
      list.push(s);
      splitsByExp.set(s.expense_id, list);
    }

    const lines: string[] = [];
    lines.push(['Section', 'Date', 'Title/From', 'Category/To', 'PaidBy', 'Amount', 'Currency', 'SplitDetails'].join(','));

    for (const exp of expenses) {
      const payer = memberMap.get(exp.paid_by_member_id)?.name ?? 'Unknown';
      const detail = (splitsByExp.get(exp.id) ?? [])
        .map(
          (s) =>
            `${memberMap.get(s.member_id)?.name ?? '?'}:${minorToInputString(s.share_minor, trip.base_currency)}`
        )
        .join(' | ');
      lines.push(
        [
          'Expense',
          exp.expense_date,
          `"${exp.title.replace(/"/g, '""')}"`,
          exp.category,
          `"${payer}"`,
          minorToInputString(exp.amount_minor, trip.base_currency),
          trip.base_currency,
          `"${detail}"`,
        ].join(',')
      );
    }

    for (const tr of analytics.simplifiedTransfers) {
      const from = memberMap.get(tr.fromMemberId)?.name ?? 'Unknown';
      const to = memberMap.get(tr.toMemberId)?.name ?? 'Unknown';
      lines.push(
        [
          'Settlement',
          trip.closed_at?.slice(0, 10) || trip.end_date,
          `"${from}"`,
          `"${to}"`,
          '',
          minorToInputString(tr.amountMinor, trip.base_currency),
          trip.base_currency,
          tr.isSettled ? 'Settled' : 'Pending',
        ].join(',')
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trip.join_code.toLowerCase()}-tripsplit-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    const paymentLines =
      analytics.simplifiedTransfers.length === 0
        ? ['All group balances are settled (0 transfers needed).']
        : analytics.simplifiedTransfers.map((tr) => {
            const from = memberMap.get(tr.fromMemberId)?.name ?? 'Member';
            const to = memberMap.get(tr.toMemberId)?.name ?? 'Member';
            const status = tr.isSettled ? 'Settled' : 'Pending';
            return `- ${from} -> ${to}: ${formatMinor(tr.amountMinor, trip.base_currency)} (${status})`;
          });

    const summary = [
      `TripSplit Settlement: ${trip.name} (${trip.join_code})`,
      `Route: ${trip.origin} -> ${trip.destination} (${trip.start_date} to ${trip.end_date})`,
      `Total Spend: ${formatMinor(analytics.totalSpendMinor, trip.base_currency)} | Avg/Person: ${formatMinor(analytics.perPersonAverageMinor, trip.base_currency)}`,
      `Minimized Transfers (${analytics.simplifiedEdgeCount}, down from ${analytics.unsimplifiedEdgeCount} direct IOUs):`,
      ...paymentLines,
    ].join('\n');

    await navigator.clipboard?.writeText(summary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner: Official Closed Settlement vs Live Projected Preview */}
      <div
        className={`rounded-2xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isClosed
            ? 'border-emerald-500/40 bg-emerald-500/10'
            : 'border-amber-500/35 bg-amber-500/10'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              isClosed ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
            }`}
          >
            {isClosed ? <CheckCircle2 className="w-6 h-6" /> : <TrendingUp className="w-6 h-6" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[var(--fg)]">
                {isClosed ? 'Official Final Trip Settlement' : 'Live Projected Settlement & Analytics'}
              </h2>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                  isClosed
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-600/20 text-amber-800 dark:text-amber-200'
                }`}
              >
                {isClosed ? 'Trip Closed & Locked' : 'Trip Active (Live Preview)'}
              </span>
            </div>
            <p className="text-sm text-[var(--fg-muted)] mt-1">
              {isClosed
                ? `Finalized ${trip.closed_at ? formatUtcDateTime(trip.closed_at) : ''}. Expenses and route are locked; balances sum strictly to ${formatMinor(analytics.invariantCheckSum, trip.base_currency)}.`
                : 'Close the trip once all stops and expenses are logged to generate the locked end-of-trip settlement report.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-medium hover:border-[var(--border-strong)] transition"
          >
            {copiedSummary ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            {copiedSummary ? 'Copied!' : 'Copy Summary'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-medium hover:border-[var(--border-strong)] transition"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-medium hover:border-[var(--border-strong)] transition"
          >
            <Printer className="w-4 h-4" />
            Print Report
          </button>
          {isAdmin && !isClosed && (
            <button
              type="button"
              onClick={onCloseTrip}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm"
            >
              <Lock className="w-4 h-4" />
              Close Trip & Settle
            </button>
          )}
          {isAdmin && isClosed && (
            <button
              type="button"
              onClick={onReopenTrip}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-sm font-medium hover:bg-[var(--surface-muted)] transition"
            >
              <RotateCcw className="w-4 h-4" />
              Reopen Trip
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-medium text-[var(--fg-muted)] uppercase tracking-wider">Total Trip Cost</p>
          <p className="text-2xl font-extrabold font-mono-num mt-1 text-[var(--fg)]">
            {formatMinor(analytics.totalSpendMinor, trip.base_currency)}
          </p>
          <p className="text-xs text-[var(--fg-muted)] mt-1">{expenses.length} recorded expenses</p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-medium text-[var(--fg-muted)] uppercase tracking-wider">Avg Per Person</p>
          <p className="text-2xl font-extrabold font-mono-num mt-1 text-[var(--fg)]">
            {formatMinor(analytics.perPersonAverageMinor, trip.base_currency)}
          </p>
          <p className="text-xs text-[var(--fg-muted)] mt-1">
            Across {analytics.totalMemberCount} members ({analytics.activeMemberCount} active)
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-medium text-[var(--fg-muted)] uppercase tracking-wider">Debt Simplification</p>
          <p className="text-2xl font-extrabold font-mono-num mt-1 text-[var(--accent)]">
            {analytics.simplifiedEdgeCount} payments
          </p>
          <p className="text-xs text-[var(--fg-muted)] mt-1">
            Down from {analytics.unsimplifiedEdgeCount} direct IOUs
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs font-medium text-[var(--fg-muted)] uppercase tracking-wider">Ledger Balance Sum</p>
          <p className="text-2xl font-extrabold font-mono-num mt-1 text-emerald-600 dark:text-emerald-400">
            {formatMinor(analytics.invariantCheckSum, trip.base_currency)}
          </p>
          <p className="text-xs text-[var(--fg-muted)] mt-1">Zero rounding loss verified</p>
        </div>
      </div>

      {/* Settlement Plan + Debt Simplification Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[var(--fg)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                Minimized Settlement Plan
              </h3>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Exact fewest transfers needed after eliminating circular and offsetting debts.
              </p>
            </div>
          </div>

          {analytics.simplifiedTransfers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] p-6 text-center">
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                All squared up! Zero settlement payments needed.
              </p>
              <p className="text-xs text-[var(--fg-muted)] mt-1">
                Either no expenses have been logged yet or everyone’s net balance is ₹0.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {analytics.simplifiedTransfers.map((tr) => {
                const from = memberMap.get(tr.fromMemberId);
                const to = memberMap.get(tr.toMemberId);
                const key = `${tr.fromMemberId}::${tr.toMemberId}`;
                const busy = togglingKey === key;

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                      tr.isSettled
                        ? 'border-emerald-500/35 bg-emerald-500/8'
                        : 'border-[var(--border)] bg-[var(--surface-muted)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className="inline-flex items-center gap-1.5 font-semibold text-sm px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)]"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: from?.avatar_color || '#64748b' }}
                        />
                        {from?.name ?? 'Member'}
                      </span>
                      <span className="text-xs text-[var(--fg-muted)] font-medium">pays</span>
                      <ArrowRight className="w-4 h-4 text-[var(--accent)]" />
                      <span
                        className="inline-flex items-center gap-1.5 font-semibold text-sm px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)]"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: to?.avatar_color || '#0f766e' }}
                        />
                        {to?.name ?? 'Member'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      <span className="text-lg font-extrabold font-mono-num text-[var(--fg)]">
                        {formatMinor(tr.amountMinor, trip.base_currency)}
                      </span>
                      <button
                        type="button"
                        disabled={!actorMember || busy}
                        onClick={async () => {
                          setTogglingKey(key);
                          try {
                            await onToggleSettled(
                              tr.fromMemberId,
                              tr.toMemberId,
                              tr.amountMinor,
                              !tr.isSettled
                            );
                          } finally {
                            setTogglingKey(null);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition no-print ${
                          tr.isSettled
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                            : 'bg-[var(--surface)] text-[var(--fg)] border-[var(--border-strong)] hover:border-[var(--accent)]'
                        } disabled:opacity-50`}
                      >
                        {tr.isSettled ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Paid
                          </>
                        ) : (
                          <>
                            <Circle className="w-3.5 h-3.5" />
                            Mark Settled
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Raw vs Simplified Comparison */}
        <section className="lg:col-span-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="text-base font-bold text-[var(--fg)]">How Debt Simplification Helped</h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Direct expense-by-expense IOUs ({analytics.unsimplifiedEdgeCount}) vs. simplified cash flow ({analytics.simplifiedEdgeCount}).
          </p>

          <div className="mt-4 space-y-2 max-h-[260px] overflow-y-auto pr-1">
            {analytics.rawPairwiseDebts.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)] py-4 text-center">No pairwise obligations yet.</p>
            ) : (
              analytics.rawPairwiseDebts.map((edge, idx) => {
                const from = memberMap.get(edge.fromMemberId)?.name ?? '?';
                const to = memberMap.get(edge.toMemberId)?.name ?? '?';
                return (
                  <div
                    key={`${edge.fromMemberId}-${edge.toMemberId}-${idx}`}
                    className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]"
                  >
                    <span className="text-[var(--fg-muted)]">
                      <strong className="text-[var(--fg)]">{from}</strong> →{' '}
                      <strong className="text-[var(--fg)]">{to}</strong>
                    </span>
                    <span className="font-mono-num font-semibold text-[var(--fg)]">
                      {formatMinor(edge.amountMinor, trip.base_currency)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
          {analytics.unsimplifiedEdgeCount > analytics.simplifiedEdgeCount && (
            <div className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--accent)] font-medium">
              Saved {analytics.unsimplifiedEdgeCount - analytics.simplifiedEdgeCount} extra{' '}
              {analytics.unsimplifiedEdgeCount - analytics.simplifiedEdgeCount === 1
                ? 'payment'
                : 'payments'}{' '}
              by netting mutual and circular flows.
            </div>
          )}
        </section>
      </div>

      {/* Charts Row: Category Donut + Day-wise Spend Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Category-wise Breakdown Chart */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="text-base font-bold text-[var(--fg)]">Category-wise Spend Breakdown</h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Distribution across stay, food, transport, activities, shopping, and other.
          </p>

          <div className="mt-5 flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-44 h-44 shrink-0">
              <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90" role="img" aria-label="Category spending donut chart">
                <circle
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth="22"
                />
                {nonZeroCats.map((cat) => {
                  const fraction = cat.totalMinor / Math.max(1, analytics.totalSpendMinor);
                  const segLength = fraction * circumference;
                  const dashArray = `${segLength} ${circumference - segLength}`;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += segLength;
                  const meta = CATEGORY_META[cat.category];
                  const isHovered = hoveredCategory === cat.category;

                  return (
                    <circle
                      key={cat.category}
                      cx="90"
                      cy="90"
                      r={radius}
                      fill="none"
                      stroke={meta.color}
                      strokeWidth={isHovered ? 26 : 22}
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredCategory(cat.category)}
                      onMouseLeave={() => setHoveredCategory(null)}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                <span className="text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                  {hoveredCategory ? CATEGORY_META[hoveredCategory as keyof typeof CATEGORY_META]?.label : 'Total'}
                </span>
                <span className="text-sm font-extrabold font-mono-num text-[var(--fg)] mt-0.5">
                  {hoveredCategory
                    ? formatMinor(
                        analytics.categoryBreakdown.find((c) => c.category === hoveredCategory)?.totalMinor ?? 0,
                        trip.base_currency
                      )
                    : formatMinor(analytics.totalSpendMinor, trip.base_currency)}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              {analytics.categoryBreakdown.map((cat) => {
                const meta = CATEGORY_META[cat.category];
                return (
                  <div
                    key={cat.category}
                    onMouseEnter={() => setHoveredCategory(cat.category)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    className="space-y-1 cursor-default"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fg)]">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <CategoryGlyph category={cat.category} className="w-3.5 h-3.5 opacity-75" />
                        {meta.label}
                        <span className="text-[var(--fg-muted)]">({cat.count})</span>
                      </span>
                      <span className="font-mono-num font-semibold text-[var(--fg)]">
                        {formatMinor(cat.totalMinor, trip.base_currency)}{' '}
                        <span className="text-[var(--fg-muted)] font-normal">({cat.percentage}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${cat.percentage}%`,
                          backgroundColor: meta.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Day-wise Spending Trend Chart */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="text-base font-bold text-[var(--fg)]">Day-wise Spending Trend</h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Daily spend bars across the trip timeline, including mid-trip join & exit milestones.
          </p>

          <div className="mt-5">
            {analytics.dailyTrend.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)] py-10 text-center">No trip days configured.</p>
            ) : (
              <div className="space-y-3">
                <div className="h-48 flex items-end gap-2 pt-6 pb-2 border-b border-[var(--border)] overflow-x-auto">
                  {analytics.dailyTrend.map((day) => {
                    const pct = Math.max(day.totalMinor > 0 ? 8 : 2, Math.round((day.totalMinor / maxDayTotal) * 100));
                    return (
                      <div
                        key={day.date}
                        className="flex-1 min-w-[46px] h-full flex flex-col items-center justify-end gap-1 group"
                      >
                        <span className="text-[10px] font-mono-num text-[var(--fg-muted)] group-hover:text-[var(--fg)] truncate max-w-full">
                          {day.totalMinor > 0 ? formatMinor(day.totalMinor, trip.base_currency) : '—'}
                        </span>
                        <div className="w-full max-w-[38px] flex-1 flex items-end justify-center">
                          <div
                            className={`w-full rounded-t-lg transition-all duration-300 ${
                              day.totalMinor > 0
                                ? 'bg-[var(--accent)] group-hover:bg-[var(--accent-hover)]'
                                : 'bg-[var(--border)]'
                            }`}
                            style={{ height: `${pct}%` }}
                            title={`${day.label} (${day.date}): ${formatMinor(day.totalMinor, trip.base_currency)}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {analytics.dailyTrend.map((day) => (
                    <div key={`lbl-${day.date}`} className="flex-1 min-w-[46px] text-center">
                      <div className="text-[11px] font-semibold text-[var(--fg)]">{day.label}</div>
                      <div className="text-[10px] text-[var(--fg-muted)]">{day.date.slice(5)}</div>
                      {day.events.length > 0 && (
                        <div className="mt-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-700 dark:text-purple-300 truncate" title={day.events.join(', ')}>
                          {day.events[0]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Paid vs Actually Consumed Chart + Responsive Accessible Table */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
        <div>
          <h3 className="text-base font-bold text-[var(--fg)]">Who Paid vs. Who Actually Consumed</h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Compares out-of-pocket payments against actual fair share (excluding pre-join and post-exit expenses).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {analytics.memberBalances.map((b) => {
            const paidPct = Math.round((b.paidMinor / maxPersonBar) * 100);
            const consPct = Math.round((b.consumedMinor / maxPersonBar) * 100);
            return (
              <div key={b.member.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-[var(--fg)] flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: b.member.avatar_color }}
                    />
                    {b.member.name}
                    {b.member.status === 'left' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--fg-muted)]">
                        Left {b.member.left_date}
                      </span>
                    )}
                  </span>
                  <span
                    className={`text-xs font-mono-num font-bold ${
                      b.netMinor > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : b.netMinor < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {b.netMinor > 0
                      ? `Gets ${formatMinor(b.netMinor, trip.base_currency)}`
                      : b.netMinor < 0
                        ? `Owes ${formatMinor(-b.netMinor, trip.base_currency)}`
                        : 'Settled'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-[var(--fg-muted)]">Paid</span>
                    <div className="flex-1 h-2.5 rounded-full bg-[var(--surface)] overflow-hidden">
                      <div className="h-full bg-[var(--accent)] rounded-full" style={{ width: `${paidPct}%` }} />
                    </div>
                    <span className="w-24 text-right font-mono-num font-medium">
                      {formatMinor(b.paidMinor, trip.base_currency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-[var(--fg-muted)]">Consumed</span>
                    <div className="flex-1 h-2.5 rounded-full bg-[var(--surface)] overflow-hidden">
                      <div className="h-full bg-amber-500 rounded-full" style={{ width: `${consPct}%` }} />
                    </div>
                    <span className="w-24 text-right font-mono-num font-medium">
                      {formatMinor(b.consumedMinor, trip.base_currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Accessible Responsive Table */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="ledger-summary-caption"
          className="table-wrapper rounded-xl border border-[var(--border)]"
        >
          <table
            className="tripsplit-table text-sm"
            style={
              {
                '--label-2': '"Paid"',
                '--label-3': '"Consumed"',
                '--label-4': '"Net Balance"',
                '--label-5': '"Window"',
              } as React.CSSProperties
            }
          >
            <caption id="ledger-summary-caption" className="visually-hidden">
              Member Paid versus Consumed and Net Balance Summary
            </caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-[var(--fg-muted)]">
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Total Paid</th>
                <th className="px-4 py-3 font-semibold">Actual Consumed</th>
                <th className="px-4 py-3 font-semibold">Net Balance</th>
                <th className="px-4 py-3 font-semibold">Participation Window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {analytics.memberBalances.map((b) => (
                <tr key={b.member.id} className="hover:bg-[var(--surface-muted)]/60">
                  <th scope="row" className="px-4 py-3 font-semibold text-[var(--fg)]">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: b.member.avatar_color }}
                      />
                      {b.member.name}
                      {b.member.role === 'admin' && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                          Admin
                        </span>
                      )}
                    </span>
                  </th>
                  <td className="px-4 py-3 font-mono-num">
                    {formatMinor(b.paidMinor, trip.base_currency)}
                  </td>
                  <td className="px-4 py-3 font-mono-num">
                    {formatMinor(b.consumedMinor, trip.base_currency)}
                  </td>
                  <td
                    className={`px-4 py-3 font-mono-num font-bold ${
                      b.netMinor > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : b.netMinor < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {formatMinor(b.netMinor, trip.base_currency, { signed: true })}
                  </td>
                  <td className="px-4 py-3 text-xs text-[var(--fg-muted)]">
                    From {b.member.joined_date}
                    {b.member.left_date ? ` → Left ${b.member.left_date}` : ' → Ongoing'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
