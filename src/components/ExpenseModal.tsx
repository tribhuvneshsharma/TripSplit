'use client';

import { AlertTriangle, Calendar, Check, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  SUPPORTED_CURRENCIES,
  convertMinorDeterministic,
  formatMinor,
  minorToInputString,
  parseMajorToMinor,
  suggestFxRate,
} from '@/lib/tripsplit/currency';
import { todayLocalIso } from '@/lib/tripsplit/date-utils';
import {
  EXPENSE_CATEGORIES,
  computeEqualSplits,
  evaluateMemberEligibility,
} from '@/lib/tripsplit/split-engine';
import type {
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  RouteStop,
  SplitType,
  Trip,
  TripMember,
} from '@/lib/tripsplit/types';
import { ModalDialog } from './ModalDialog';
import { CATEGORY_META, CategoryGlyph } from './TravelModeIcon';

interface ExpenseModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  actorMember: TripMember;
  editingExpense: Expense | null;
  existingSplits: ExpenseSplit[];
  onSave: (payload: {
    expenseId?: string;
    expectedVersion?: number;
    title: string;
    amount: string;
    inputCurrency: string;
    fxRate?: number;
    category: ExpenseCategory;
    expenseDate: string;
    expenseTime: string | null;
    paidByMemberId: string;
    splitType: SplitType;
    selectedMemberIds: string[];
    exactShares?: Record<string, string>;
    isUpfrontFixed: boolean;
    stopId: string | null;
    notes: string;
  }) => Promise<void>;
}

export function ExpenseModal({
  open,
  onClose,
  trip,
  members,
  stops,
  actorMember,
  editingExpense,
  existingSplits,
  onSave,
}: ExpenseModalProps) {
  const isAdmin = actorMember.role === 'admin';
  const [todayIso, setTodayIso] = useState(trip.start_date);
  const defaultDate =
    todayIso >= trip.start_date && todayIso <= trip.end_date ? todayIso : trip.start_date;

  useEffect(() => {
    setTodayIso(todayLocalIso());
  }, []);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [inputCurrency, setInputCurrency] = useState(trip.base_currency);
  const [fxRateStr, setFxRateStr] = useState('1');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [expenseDate, setExpenseDate] = useState(defaultDate);
  const [expenseTime, setExpenseTime] = useState('');
  const [paidByMemberId, setPaidByMemberId] = useState(actorMember.id);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exactShares, setExactShares] = useState<Record<string, string>>({});
  const [isUpfrontFixed, setIsUpfrontFixed] = useState(false);
  const [stopId, setStopId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync initial form state when opening modal
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);

    if (editingExpense) {
      const expSplits = existingSplits.filter(
        (s) => s.expense_id === editingExpense.id && s.is_active !== false
      );
      setTitle(editingExpense.title);
      setInputCurrency(editingExpense.original_currency || editingExpense.currency);
      setFxRateStr(editingExpense.fx_rate ? String(editingExpense.fx_rate) : '1');
      setAmount(
        minorToInputString(
          editingExpense.original_amount_minor ?? editingExpense.amount_minor,
          editingExpense.original_currency || editingExpense.currency
        )
      );
      setCategory(editingExpense.category);
      setExpenseDate(editingExpense.expense_date);
      setExpenseTime(editingExpense.expense_time || '');
      setPaidByMemberId(editingExpense.paid_by_member_id);
      setSplitType(editingExpense.split_type);
      setSelectedIds(expSplits.map((s) => s.member_id));
      const exactMap: Record<string, string> = {};
      for (const s of expSplits) {
        exactMap[s.member_id] = minorToInputString(s.share_minor, trip.base_currency);
      }
      setExactShares(exactMap);
      setIsUpfrontFixed(editingExpense.is_upfront_fixed);
      setStopId(editingExpense.stop_id || '');
      setNotes(editingExpense.notes || '');
      return;
    }

    setTitle('');
    setAmount('');
    setInputCurrency(trip.base_currency);
    setFxRateStr('1');
    setCategory('food');
    setExpenseDate(defaultDate);
    setExpenseTime('');
    setPaidByMemberId(actorMember.id);
    setSplitType('equal');
    setIsUpfrontFixed(false);
    setStopId('');
    setNotes('');
    setExactShares({});

    const elig = members
      .filter((m) =>
        evaluateMemberEligibility(m, defaultDate, new Date().toISOString(), false).eligible
      )
      .map((m) => m.id);
    setSelectedIds(elig.length > 0 ? elig : [actorMember.id]);
  }, [open, editingExpense, existingSplits, trip.base_currency, defaultDate, actorMember.id, members]);

  // Compute eligibility map dynamically for chosen date/time
  const hasExplicitTime = Boolean(expenseTime);
  const expenseAtIso = hasExplicitTime
    ? `${expenseDate}T${expenseTime}:00Z`
    : editingExpense && expenseDate === editingExpense.expense_date
      ? editingExpense.expense_at
      : editingExpense || expenseDate !== todayIso
        ? `${expenseDate}T12:00:00Z`
        : new Date().toISOString();

  const eligibilityById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateMemberEligibility>>();
    for (const m of members) {
      map.set(m.id, evaluateMemberEligibility(m, expenseDate, expenseAtIso, hasExplicitTime));
    }
    return map;
  }, [members, expenseDate, expenseAtIso, hasExplicitTime]);

  // When user changes date/time on a NEW expense, auto-adjust default selection to eligible members
  const handleDateOrTimeChange = (nextDate: string, nextTime: string) => {
    setExpenseDate(nextDate);
    setExpenseTime(nextTime);
    if (!editingExpense) {
      const nextIso = nextTime
        ? `${nextDate}T${nextTime}:00Z`
        : nextDate === todayIso
          ? new Date().toISOString()
          : `${nextDate}T12:00:00Z`;
      const autoEligible = members
        .filter((m) => evaluateMemberEligibility(m, nextDate, nextIso, Boolean(nextTime)).eligible)
        .map((m) => m.id);
      setSelectedIds(autoEligible);
    }
  };

  // Compute base minor total safely
  const parsedBaseMinor = useMemo(() => {
    try {
      if (!amount.trim()) return 0;
      const raw = parseMajorToMinor(amount.trim(), inputCurrency);
      if (raw <= 0) return 0;
      if (inputCurrency === trip.base_currency) return raw;
      const fx = Number(fxRateStr);
      if (!Number.isFinite(fx) || fx <= 0) return 0;
      return convertMinorDeterministic(raw, inputCurrency, trip.base_currency, fx);
    } catch {
      return 0;
    }
  }, [amount, inputCurrency, fxRateStr, trip.base_currency]);

  const equalPreviewMap = useMemo(() => {
    if (splitType !== 'equal' || parsedBaseMinor <= 0 || selectedIds.length === 0) {
      return new Map<string, number>();
    }
    try {
      const rows = computeEqualSplits(parsedBaseMinor, selectedIds, paidByMemberId, title || 'preview');
      return new Map(rows.map((r) => [r.memberId, r.shareMinor]));
    } catch {
      return new Map<string, number>();
    }
  }, [splitType, parsedBaseMinor, selectedIds, paidByMemberId, title]);

  const exactSumMinor = useMemo(() => {
    if (splitType !== 'exact') return 0;
    let sum = 0;
    for (const id of selectedIds) {
      try {
        const val = exactShares[id]?.trim() || '0';
        sum += parseMajorToMinor(val, trip.base_currency);
      } catch {
        return NaN;
      }
    }
    return sum;
  }, [splitType, selectedIds, exactShares, trip.base_currency]);

  const exactDiffMinor = parsedBaseMinor - (Number.isFinite(exactSumMinor) ? exactSumMinor : 0);

  const toggleMember = (memberId: string) => {
    const elig = eligibilityById.get(memberId);
    const isCurrentlySelected = selectedIds.includes(memberId);
    if (!isCurrentlySelected && elig && !elig.eligible && !isAdmin) {
      return; // Members cannot override late-joiner/early-leaver rule
    }
    setSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  };

  const handleEqualizeExact = () => {
    if (parsedBaseMinor <= 0 || selectedIds.length === 0) return;
    const rows = computeEqualSplits(parsedBaseMinor, selectedIds, paidByMemberId, 'eq');
    const next: Record<string, string> = {};
    for (const r of rows) {
      next[r.memberId] = minorToInputString(r.shareMinor, trip.base_currency);
    }
    setExactShares(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!title.trim()) {
      setErrorMsg('Please enter an expense title.');
      return;
    }
    if (parsedBaseMinor <= 0) {
      setErrorMsg('Please enter a valid positive amount.');
      return;
    }
    if (selectedIds.length === 0) {
      setErrorMsg('Select at least one person to split this expense among.');
      return;
    }
    if (splitType === 'exact') {
      if (!Number.isFinite(exactSumMinor) || exactDiffMinor !== 0) {
        setErrorMsg(
          `Exact split amounts must add up exactly to ${formatMinor(parsedBaseMinor, trip.base_currency)}.`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      await onSave({
        expenseId: editingExpense?.id,
        expectedVersion: editingExpense?.version,
        title: title.trim(),
        amount: amount.trim(),
        inputCurrency,
        fxRate: inputCurrency !== trip.base_currency ? Number(fxRateStr) : undefined,
        category,
        expenseDate,
        expenseTime: expenseTime || null,
        paidByMemberId,
        splitType,
        selectedMemberIds: selectedIds,
        exactShares: splitType === 'exact' ? exactShares : undefined,
        isUpfrontFixed,
        stopId: stopId || null,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingExpense ? 'Edit Shared Expense' : 'Log Shared Expense'}
      subtitle="Exact minor-unit rounding with automatic late-joiner & early-leaver checks"
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Title + Amount */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7">
            <label htmlFor="exp-title" className="block text-sm font-semibold mb-1">
              What was this for? <span className="text-rose-500">*</span>
            </label>
            <input
              id="exp-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Jaipur Hotel, Dinner, Scooter Rental"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-5">
            <label htmlFor="exp-amount" className="block text-sm font-semibold mb-1">
              Amount ({inputCurrency}) <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-1.5">
              <input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="flex-1 min-w-0 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm font-mono-num font-semibold"
              />
              <select
                aria-label="Expense Currency"
                value={inputCurrency}
                onChange={(e) => {
                  const nextCur = e.target.value;
                  setInputCurrency(nextCur);
                  setFxRateStr(String(suggestFxRate(nextCur, trip.base_currency)));
                }}
                className="w-24 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-2 py-2 text-xs font-semibold"
              >
                {Object.keys(SUPPORTED_CURRENCIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* FX Rate Conversion row if foreign currency */}
        {inputCurrency !== trip.base_currency && (
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/8 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--fg)]">
                Locked FX Rate (1 {inputCurrency} → {trip.base_currency}):
              </span>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                value={fxRateStr}
                onChange={(e) => setFxRateStr(e.target.value)}
                className="w-24 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs font-mono-num"
              />
            </div>
            <span className="font-mono-num font-bold text-[var(--accent)]">
              Converted: {formatMinor(parsedBaseMinor, trip.base_currency)}
            </span>
          </div>
        )}

        {/* Category Pills */}
        <fieldset>
          <legend className="text-sm font-semibold mb-1.5">Category</legend>
          <div className="flex flex-wrap gap-1.5">
            {EXPENSE_CATEGORIES.map((cat) => {
              const meta = CATEGORY_META[cat];
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                    active
                      ? `${meta.badgeClass} shadow-xs`
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  <CategoryGlyph category={cat} className="w-3.5 h-3.5" />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Date, Time, Payer, Stop */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="exp-date" className="block text-xs font-semibold mb-1">
              Date
            </label>
            <input
              id="exp-date"
              type="date"
              required
              value={expenseDate}
              onChange={(e) => handleDateOrTimeChange(e.target.value, expenseTime)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="exp-time" className="block text-xs font-semibold mb-1">
              Time (optional)
            </label>
            <input
              id="exp-time"
              type="time"
              value={expenseTime}
              onChange={(e) => handleDateOrTimeChange(expenseDate, e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="exp-payer" className="block text-xs font-semibold mb-1">
              Paid By (1 person)
            </label>
            <select
              id="exp-payer"
              value={paidByMemberId}
              onChange={(e) => setPaidByMemberId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.status === 'left' ? '(Left)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="exp-stop" className="block text-xs font-semibold mb-1">
              Route Stop
            </label>
            <select
              id="exp-stop"
              value={stopId}
              onChange={(e) => setStopId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            >
              <option value="">General / All Trip</option>
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.order_index + 1} {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Upfront Fixed Cost toggle */}
        <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={isUpfrontFixed}
            onChange={(e) => setIsUpfrontFixed(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
          />
          <span className="text-xs">
            <strong className="text-[var(--fg)] block">Inherent / Upfront Fixed Cost</strong>
            <span className="text-[var(--fg-muted)]">
              Tag advance bookings (hotel, cab, rental, tickets) entered before or up front for confirmed travelers.
            </span>
          </span>
        </label>

        {/* Split Type & Smart Participant Selection */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
              <button
                type="button"
                onClick={() => setSplitType('equal')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  splitType === 'equal'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                Equal Split
              </button>
              <button
                type="button"
                onClick={() => setSplitType('exact')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  splitType === 'exact'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                Exact Amounts
              </button>
            </div>

            {splitType === 'exact' && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleEqualizeExact}
                  className="text-[var(--accent)] font-semibold hover:underline"
                >
                  Auto-fill equal
                </button>
                <span
                  className={`font-mono-num font-bold px-2.5 py-1 rounded-lg ${
                    exactDiffMinor === 0 && parsedBaseMinor > 0
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {exactDiffMinor === 0 && parsedBaseMinor > 0
                    ? 'Balanced ✓'
                    : `Remaining: ${formatMinor(exactDiffMinor, trip.base_currency)}`}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {members.map((m) => {
              const elig = eligibilityById.get(m.id);
              const isEligible = elig?.eligible ?? true;
              const checked = selectedIds.includes(m.id);
              const lockedOut = !isEligible && !isAdmin;
              const previewShare = equalPreviewMap.get(m.id) ?? 0;

              return (
                <div
                  key={m.id}
                  className={`rounded-xl border px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition ${
                    checked
                      ? 'border-[var(--accent)]/50 bg-[var(--surface)]'
                      : 'border-[var(--border)] bg-[var(--surface)]/60 opacity-85'
                  }`}
                >
                  <label className={`flex items-center gap-2.5 flex-1 ${lockedOut ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={lockedOut}
                      onChange={() => toggleMember(m.id)}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.avatar_color }}
                    />
                    <span className="text-sm font-semibold text-[var(--fg)]">{m.name}</span>
                    {m.id === paidByMemberId && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                        Payer
                      </span>
                    )}
                    {!isEligible && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300">
                        <Calendar className="w-3 h-3" />
                        {elig?.detail}
                        {isAdmin && checked ? ' (Admin override)' : isAdmin ? ' · Admin can include' : ' · Excluded'}
                      </span>
                    )}
                  </label>

                  {checked && splitType === 'equal' && (
                    <span className="text-xs font-mono-num font-bold text-[var(--fg)] flex items-center gap-1">
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      {formatMinor(previewShare, trip.base_currency)}
                    </span>
                  )}

                  {checked && splitType === 'exact' && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-[var(--fg-muted)]">{trip.base_currency}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Exact share for ${m.name}`}
                        value={exactShares[m.id] ?? ''}
                        onChange={(e) =>
                          setExactShares((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        placeholder="0.00"
                        className="w-28 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono-num font-semibold"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!isAdmin && members.some((m) => !eligibilityById.get(m.id)?.eligible) && (
            <p className="text-[11px] text-[var(--fg-muted)] flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              Late joiners and departed members are excluded automatically outside their active trip window. Only a Trip Admin can override this.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="exp-notes" className="block text-xs font-semibold mb-1">
            Notes (optional)
          </label>
          <input
            id="exp-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Receipt ref, booking ID, or context..."
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {submitting ? 'Saving…' : editingExpense ? 'Update Expense' : 'Add Expense'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
