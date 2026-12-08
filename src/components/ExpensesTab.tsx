'use client';

import {
  Edit3,
  Filter,
  Pin,
  Plus,
  Receipt,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatMinor } from '@/lib/tripsplit/currency';
import { EXPENSE_CATEGORIES } from '@/lib/tripsplit/split-engine';
import type {
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  RouteStop,
  Trip,
  TripMember,
} from '@/lib/tripsplit/types';
import { CATEGORY_META, CategoryGlyph } from './TravelModeIcon';

interface ExpensesTabProps {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  actorMember: TripMember | null;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => Promise<void>;
}

export function ExpensesTab({
  trip,
  members,
  stops,
  expenses,
  splits,
  actorMember,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
}: ExpensesTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [payerFilter, setPayerFilter] = useState<string>('all');
  const [upfrontOnly, setUpfrontOnly] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const stopMap = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);
  const splitsByExpense = useMemo(() => {
    const map = new Map<string, ExpenseSplit[]>();
    for (const s of splits) {
      if (s.is_active === false) continue;
      const list = map.get(s.expense_id) ?? [];
      list.push(s);
      map.set(s.expense_id, list);
    }
    return map;
  }, [splits]);

  const filtered = useMemo(() => {
    return expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (payerFilter !== 'all' && e.paid_by_member_id !== payerFilter) return false;
      if (upfrontOnly && !e.is_upfront_fixed) return false;
      return true;
    });
  }, [expenses, categoryFilter, payerFilter, upfrontOnly]);

  const isClosed = trip.status === 'closed';
  const filteredSum = filtered.reduce((acc, e) => acc + e.amount_minor, 0);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--fg)]">
            Shared Expenses ({filtered.length}) ·{' '}
            <span className="font-mono-num text-[var(--accent)]">
              {formatMinor(filteredSum, trip.base_currency)}
            </span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)]">
            Every split is computed in exact integer minor units ({trip.base_currency}) so sums always match to the last unit.
          </p>
        </div>

        {actorMember && !isClosed && (
          <button
            type="button"
            onClick={onAddExpense}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--fg-muted)] mr-1">
          <Filter className="w-3.5 h-3.5" /> Filters:
        </span>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium min-h-[38px]"
        >
          <option value="all">All Categories</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_META[c].label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by payer"
          value={payerFilter}
          onChange={(e) => setPayerFilter(e.target.value)}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium min-h-[38px]"
        >
          <option value="all">Paid by Anyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              Paid by {m.name}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] cursor-pointer min-h-[38px]">
          <input
            type="checkbox"
            checked={upfrontOnly}
            onChange={(e) => setUpfrontOnly(e.target.checked)}
            className="w-3.5 h-3.5 accent-[var(--accent)]"
          />
          Upfront / Fixed only
        </label>
      </div>

      {/* Expenses List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-10 text-center space-y-2">
          <Receipt className="w-8 h-8 mx-auto text-[var(--fg-muted)] opacity-60" />
          <p className="text-sm font-semibold text-[var(--fg)]">No matching expenses yet</p>
          <p className="text-xs text-[var(--fg-muted)]">
            {expenses.length === 0
              ? 'Log your first hotel booking, meal, or ticket to start tracking live balances.'
              : 'Try clearing one of the filters above.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((exp) => {
            const payer = memberMap.get(exp.paid_by_member_id);
            const stop = exp.stop_id ? stopMap.get(exp.stop_id) : null;
            const catMeta = CATEGORY_META[exp.category];
            const expSplits = splitsByExpense.get(exp.id) ?? [];
            const canDelete =
              actorMember &&
              !isClosed &&
              (actorMember.role === 'admin' ||
                actorMember.id === exp.paid_by_member_id ||
                actorMember.id === exp.created_by_member_id);

            return (
              <article
                key={exp.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--border-strong)] transition"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${catMeta.badgeClass}`}
                      >
                        <CategoryGlyph category={exp.category} className="w-3 h-3" />
                        {catMeta.label}
                      </span>
                      <span className="text-xs font-mono-num text-[var(--fg-muted)]">
                        {exp.expense_date}
                        {exp.expense_time ? ` · ${exp.expense_time}` : ''}
                      </span>
                      {exp.is_upfront_fixed && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                          <Pin className="w-3 h-3" />
                          Upfront Fixed
                        </span>
                      )}
                      {stop && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--fg-muted)]">
                          @{stop.name}
                        </span>
                      )}
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--fg-muted)]">
                        {exp.split_type === 'equal' ? 'Equal split' : 'Exact split'}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--fg)]">{exp.title}</h3>

                    <p className="text-xs text-[var(--fg-muted)]">
                      Paid by{' '}
                      <strong className="text-[var(--fg)]">{payer?.name ?? 'Unknown'}</strong>
                      {exp.notes ? ` · ${exp.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-lg font-extrabold font-mono-num text-[var(--fg)]">
                        {formatMinor(exp.amount_minor, trip.base_currency)}
                      </div>
                      {exp.original_currency && exp.original_amount_minor != null && (
                        <div className="text-[11px] font-mono-num text-[var(--fg-muted)]">
                          ({formatMinor(exp.original_amount_minor, exp.original_currency)} @{' '}
                          {exp.fx_rate})
                        </div>
                      )}
                    </div>

                    {actorMember && !isClosed && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onEditExpense(exp)}
                          aria-label={`Edit ${exp.title}`}
                          className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingId === exp.id}
                            onClick={async () => {
                              setDeletingId(exp.id);
                              try {
                                await onDeleteExpense(exp.id);
                              } finally {
                                setDeletingId(null);
                              }
                            }}
                            aria-label={`Delete ${exp.title}`}
                            className="p-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Per-person Split Chips */}
                <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex flex-wrap gap-1.5">
                  {expSplits.map((sp) => {
                    const m = memberMap.get(sp.member_id);
                    const isSelfShare = sp.member_id === exp.paid_by_member_id;
                    return (
                      <span
                        key={sp.id}
                        className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]"
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: m?.avatar_color || '#64748b' }}
                        />
                        <span className="font-medium text-[var(--fg)]">{m?.name ?? '?'}</span>
                        <span className="font-mono-num text-[var(--fg-muted)]">
                          {formatMinor(sp.share_minor, trip.base_currency)}
                        </span>
                        {isSelfShare && (
                          <span className="text-[10px] text-[var(--accent)]" title="Payer's own share — not owed to themselves">
                            (self)
                          </span>
                        )}
                        {sp.is_admin_override && (
                          <span title="Included via Trip Admin override">
                            <ShieldCheck className="w-3 h-3 text-amber-600" />
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
