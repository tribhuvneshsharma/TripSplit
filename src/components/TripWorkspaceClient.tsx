'use client';

import {
  Activity,
  AlertCircle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Map as MapIcon,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  Share2,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBrowserSupabaseClient } from '@/lib/supabase/client';
import { formatMinor } from '@/lib/tripsplit/currency';
import { computeTripAnalytics } from '@/lib/tripsplit/split-engine';
import type {
  Expense,
  ExpenseCategory,
  MemberRole,
  MemberStatus,
  SplitType,
  TravelMode,
  TripMember,
  TripSnapshot,
} from '@/lib/tripsplit/types';
import { AnalyticsCharts } from './AnalyticsCharts';
import { ExpenseModal } from './ExpenseModal';
import { ExpensesTab } from './ExpensesTab';
import { InviteModal } from './InviteModal';
import { MembersTab } from './MembersTab';
import { ModalDialog } from './ModalDialog';
import { RoutePlannerTab } from './RoutePlannerTab';
import { ThemeToggle } from './ThemeToggle';
import { TRAVEL_MODE_META, TravelModeGlyph } from './TravelModeIcon';

type TabKey = 'overview' | 'route' | 'expenses' | 'members' | 'settlement';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview & Balances' },
  { key: 'route', label: 'Route & Map' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'members', label: 'Members & Roles' },
  { key: 'settlement', label: 'Settlement & Analytics' },
];

interface TripWorkspaceClientProps {
  initialSnapshot: TripSnapshot;
  initialMemberId?: string | null;
}

export function TripWorkspaceClient({
  initialSnapshot,
  initialMemberId,
}: TripWorkspaceClientProps) {
  const [snapshot, setSnapshot] = useState<TripSnapshot>(initialSnapshot);
  const [activeTab, setActiveTab] = useState<TabKey>(
    initialSnapshot.trip.status === 'closed' ? 'settlement' : 'overview'
  );
  const [actorMemberId, setActorMemberId] = useState<string | null>(initialMemberId ?? null);
  const [asOfDate, setAsOfDate] = useState<string | null>(null);

  // Modals & notifications
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [joinBannerName, setJoinBannerName] = useState('');
  const [joiningSelf, setJoiningSelf] = useState(false);
  const [closingTrip, setClosingTrip] = useState(false);

  const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [syncState, setSyncState] = useState<'connecting' | 'live' | 'polling'>('connecting');
  const [onlineNames, setOnlineNames] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    overview: null,
    route: null,
    expenses: null,
    members: null,
    settlement: null,
  });

  const showToast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setToast({ text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Resolve persisted actor identity in localStorage per trip
  useEffect(() => {
    const storageKey = `tripsplit-member-${snapshot.trip.id}`;
    const stored = localStorage.getItem(storageKey);
    if (stored && snapshot.members.some((m) => m.id === stored)) {
      setActorMemberId(stored);
      return;
    }
    if (initialMemberId && snapshot.members.some((m) => m.id === initialMemberId)) {
      setActorMemberId(initialMemberId);
      localStorage.setItem(storageKey, initialMemberId);
      return;
    }
    // For demo trips, auto-select the Admin (Aman) so evaluators can explore immediately
    if (snapshot.trip.is_demo && !stored) {
      const admin = snapshot.members.find((m) => m.role === 'admin') ?? snapshot.members[0];
      if (admin) {
        setActorMemberId(admin.id);
      }
    }
  }, [snapshot.trip.id, snapshot.trip.is_demo, snapshot.members, initialMemberId]);

  const actorMember = useMemo(
    () => snapshot.members.find((m) => m.id === actorMemberId) ?? null,
    [snapshot.members, actorMemberId]
  );

  const switchIdentity = (member: TripMember) => {
    setActorMemberId(member.id);
    localStorage.setItem(`tripsplit-member-${snapshot.trip.id}`, member.id);
    showToast(`Now acting as ${member.name} (${member.role === 'admin' ? 'Trip Admin' : 'Member'})`);
  };

  const refreshSnapshot = useCallback(
    async (quiet = true) => {
      if (!quiet) setRefreshing(true);
      try {
        const res = await fetch(`/api/trips/${encodeURIComponent(snapshot.trip.join_code)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const fresh = (await res.json()) as TripSnapshot;
        setSnapshot(fresh);
      } finally {
        if (!quiet) setRefreshing(false);
      }
    },
    [snapshot.trip.join_code]
  );

  // Supabase Realtime Postgres Changes + Presence subscription
  useEffect(() => {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setSyncState('polling');
      return;
    }

    const tripId = snapshot.trip.id;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        refreshSnapshot(true);
      }, 150);
    };

    const channel = supabase
      .channel(`trip-room-${tripId}`, {
        config: { presence: { key: actorMember?.id || 'guest' } },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trips', filter: `id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trip_members', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'route_stops', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_splits', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'settlement_payments', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trip_activity', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<{ name?: string }>();
        const names = Object.values(state)
          .flat()
          .map((p) => p.name)
          .filter((n): n is string => Boolean(n));
        setOnlineNames(Array.from(new Set(names)));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setSyncState('live');
          await channel.track({
            name: actorMember?.name || 'Guest Viewer',
            onlineAt: new Date().toISOString(),
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setSyncState('polling');
        }
      });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [snapshot.trip.id, actorMember?.id, actorMember?.name, refreshSnapshot]);

  // Polling fallback when websocket unavailable
  useEffect(() => {
    if (syncState !== 'polling') return;
    const id = setInterval(() => refreshSnapshot(true), 8000);
    return () => clearInterval(id);
  }, [syncState, refreshSnapshot]);

  const fullAnalytics = useMemo(
    () =>
      computeTripAnalytics(
        snapshot.trip,
        snapshot.members,
        snapshot.expenses,
        snapshot.splits,
        snapshot.settlements
      ),
    [snapshot]
  );

  const liveAnalytics = useMemo(
    () =>
      asOfDate
        ? computeTripAnalytics(
            snapshot.trip,
            snapshot.members,
            snapshot.expenses,
            snapshot.splits,
            snapshot.settlements,
            { asOfDate }
          )
        : fullAnalytics,
    [snapshot, asOfDate, fullAnalytics]
  );

  // API mutation helper with automatic refresh + conflict reporting
  const apiMutate = async <T,>(url: string, method: string, body?: unknown): Promise<T> => {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 409) {
        await refreshSnapshot(true);
      }
      const msg = data.error || `Request failed (${res.status})`;
      showToast(msg, 'error');
      throw new Error(msg);
    }
    await refreshSnapshot(true);
    return data as T;
  };

  const handleJoin = async (payload: { name: string; joinedDate?: string }) => {
    const data = await apiMutate<{ member: TripMember; existing?: boolean }>(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/join`,
      'POST',
      payload
    );
    switchIdentity(data.member);
    showToast(
      data.existing
        ? `Signed in as ${data.member.name}`
        : `Welcome ${data.member.name}! Join date recorded: ${data.member.joined_date}`
    );
  };

  const handleJoinBannerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinBannerName.trim()) return;
    setJoiningSelf(true);
    try {
      await handleJoin({ name: joinBannerName.trim() });
      setJoinBannerName('');
    } finally {
      setJoiningSelf(false);
    }
  };

  const handleUpdateMember = async (
    targetMemberId: string,
    payload: {
      status?: MemberStatus;
      role?: MemberRole;
      joinedDate?: string;
      leftDate?: string;
    }
  ) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/members/${targetMemberId}`,
      'PATCH',
      {
        actorMemberId: actorMember.id,
        ...payload,
      }
    );
    showToast('Member participation updated.');
  };

  const handleInsertStop = async (payload: {
    insertIndex: number;
    name: string;
    modeToNext: TravelMode;
    prevModeToNext?: TravelMode | null;
    arrivalAt?: string | null;
    departureAt?: string | null;
    durationHours?: number | null;
    notes?: string;
  }) => {
    if (!actorMember) return;
    await apiMutate(`/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/stops`, 'POST', {
      actorMemberId: actorMember.id,
      expectedRouteVersion: snapshot.trip.route_version,
      ...payload,
    });
    showToast(`Added "${payload.name}" to the shared route.`);
  };

  const handleUpdateStop = async (
    stopId: string,
    payload: {
      expectedVersion: number;
      name?: string;
      modeToNext?: TravelMode | null;
      arrivalAt?: string | null;
      departureAt?: string | null;
      durationHours?: number | null;
      notes?: string;
    }
  ) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/stops/${stopId}`,
      'PATCH',
      {
        actorMemberId: actorMember.id,
        ...payload,
      }
    );
    showToast('Route updated for all collaborators.');
  };

  const handleReorderStops = async (orderedStopIds: string[]) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/stops/reorder`,
      'POST',
      {
        actorMemberId: actorMember.id,
        expectedRouteVersion: snapshot.trip.route_version,
        orderedStopIds,
      }
    );
    showToast('Route order updated.');
  };

  const handleDeleteStop = async (stopId: string) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/stops/${stopId}`,
      'DELETE',
      {
        actorMemberId: actorMember.id,
        expectedRouteVersion: snapshot.trip.route_version,
      }
    );
    showToast('Stop removed from route.');
  };

  const handleGenerateAiGuide = async (stopId: string, forceRefresh = false) => {
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/stops/${stopId}/ai-guide`,
      'POST',
      {
        actorMemberId: actorMember?.id,
        forceRefresh,
      }
    );
    showToast('AI travel & food guide updated.');
  };

  const handleSaveExpense = async (payload: {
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
  }) => {
    if (!actorMember) throw new Error('Join the trip before adding expenses.');
    if (payload.expenseId) {
      await apiMutate(
        `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/expenses/${payload.expenseId}`,
        'PATCH',
        {
          actorMemberId: actorMember.id,
          expectedVersion: payload.expectedVersion,
          ...payload,
        }
      );
      showToast(`Updated "${payload.title}".`);
    } else {
      await apiMutate(`/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/expenses`, 'POST', {
        actorMemberId: actorMember.id,
        ...payload,
      });
      showToast(`Added "${payload.title}".`);
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/expenses/${expenseId}`,
      'DELETE',
      { actorMemberId: actorMember.id }
    );
    showToast('Expense removed.');
  };

  const handleToggleSettled = async (
    fromMemberId: string,
    toMemberId: string,
    amountMinor: number,
    isSettled: boolean
  ) => {
    if (!actorMember) return;
    await apiMutate(
      `/api/trips/${encodeURIComponent(snapshot.trip.join_code)}/settlements`,
      'POST',
      {
        actorMemberId: actorMember.id,
        fromMemberId,
        toMemberId,
        amountMinor,
        isSettled,
      }
    );
  };

  const handleCloseTrip = async () => {
    if (!actorMember) return;
    setClosingTrip(true);
    try {
      await apiMutate(`/api/trips/${encodeURIComponent(snapshot.trip.join_code)}`, 'PATCH', {
        actorMemberId: actorMember.id,
        status: 'closed',
      });
      setCloseConfirmOpen(false);
      setActiveTab('settlement');
      showToast('Trip closed! Official settlement report generated.');
    } finally {
      setClosingTrip(false);
    }
  };

  const handleReopenTrip = async () => {
    if (!actorMember) return;
    await apiMutate(`/api/trips/${encodeURIComponent(snapshot.trip.join_code)}`, 'PATCH', {
      actorMemberId: actorMember.id,
      status: 'active',
    });
    showToast('Trip reopened for editing.');
  };

  const onTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowRight' ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
    const target = TABS[nextIdx];
    setActiveTab(target.key);
    tabRefs.current[target.key]?.focus();
  };

  const isClosed = snapshot.trip.status === 'closed';

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/92 backdrop-blur-md no-print">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-display font-extrabold text-base tracking-tight text-[var(--fg)] hover:text-[var(--accent)] transition shrink-0"
            >
              <span className="w-8 h-8 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center text-sm shadow-xs">
                TS
              </span>
              <span className="hidden sm:inline">TripSplit</span>
            </Link>

            <span className="text-[var(--border-strong)]">/</span>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold truncate text-[var(--fg)]">
                  {snapshot.trip.name}
                </h1>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    isClosed
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  {isClosed ? 'Closed' : 'Active'}
                </span>
                {snapshot.trip.is_demo && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300">
                    Demo Trip
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--fg-muted)] font-mono-num truncate">
                {snapshot.trip.origin} → {snapshot.trip.destination} · {snapshot.trip.start_date} to{' '}
                {snapshot.trip.end_date} · Code: <strong>{snapshot.trip.join_code}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live Sync Indicator */}
            <span
              title={
                syncState === 'live'
                  ? `Connected via Supabase Realtime (${onlineNames.length} online)`
                  : 'Refresh sync active'
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)]"
            >
              <Radio
                className={`w-3.5 h-3.5 ${
                  syncState === 'live' ? 'text-emerald-500 animate-pulse' : 'text-amber-500'
                }`}
              />
              <span className="hidden sm:inline">
                {syncState === 'live' ? 'Live Sync' : 'Sync'}
                {onlineNames.length > 0 ? ` · ${onlineNames.length} online` : ''}
              </span>
            </span>

            <button
              type="button"
              onClick={() => refreshSnapshot(false)}
              aria-label="Refresh trip data"
              title="Refresh trip data"
              className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            {/* Acting Identity Switcher */}
            {snapshot.members.length > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs">
                {actorMember?.role === 'admin' ? (
                  <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                ) : (
                  <Shield className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                )}
                <select
                  aria-label="Acting member identity"
                  value={actorMember?.id || ''}
                  onChange={(e) => {
                    const found = snapshot.members.find((m) => m.id === e.target.value);
                    if (found) switchIdentity(found);
                  }}
                  className="bg-transparent font-semibold text-[var(--fg)] pr-1 py-1 text-xs min-h-[30px] focus:outline-none"
                >
                  {!actorMember && <option value="">Viewing as Guest…</option>}
                  {snapshot.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role === 'admin' ? 'Admin' : 'Member'})
                      {m.status === 'left' ? ' · Left' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-xs font-semibold hover:border-[var(--accent)] transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Invite</span>
            </button>

            {actorMember && !isClosed && (
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                Expense
              </button>
            )}

            <ThemeToggle />
          </div>
        </div>

        {/* Single-Row Accessible Tab Bar */}
        <div className="max-w-6xl mx-auto px-4 border-t border-[var(--border)]/60">
          <div className="tripsplit-tablist" role="tablist" aria-label="Trip sections">
            {TABS.map((t, idx) => {
              const selected = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  ref={(el) => {
                    tabRefs.current[t.key] = el;
                  }}
                  id={`tab-${t.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(t.key)}
                  onKeyDown={(e) => onTabKeyDown(e, idx)}
                  className={`tripsplit-tab px-4 py-2.5 text-sm font-semibold transition ${
                    selected ? 'text-[var(--accent)]' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  {t.label}
                  {t.key === 'route' && (
                    <span className="ml-1.5 text-[11px] font-mono-num opacity-75">
                      ({snapshot.stops.length})
                    </span>
                  )}
                  {t.key === 'expenses' && (
                    <span className="ml-1.5 text-[11px] font-mono-num opacity-75">
                      ({snapshot.expenses.length})
                    </span>
                  )}
                  {t.key === 'members' && (
                    <span className="ml-1.5 text-[11px] font-mono-num opacity-75">
                      ({snapshot.members.length})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl border px-4 py-3 shadow-lg flex items-start gap-2.5 text-sm font-medium no-print ${
            toast.kind === 'error'
              ? 'border-rose-500/40 bg-rose-600 text-white'
              : 'border-[var(--border)] bg-[var(--fg)] text-[var(--bg)]'
          }`}
        >
          {toast.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 space-y-6">
        {/* Join Banner for new visitors opening an invite link */}
        {!actorMember && !isClosed && (
          <form
            onSubmit={handleJoinBannerSubmit}
            className="rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print"
          >
            <div>
              <h2 className="text-sm font-bold text-[var(--fg)]">
                Join &ldquo;{snapshot.trip.name}&rdquo; to collaborate live
              </h2>
              <p className="text-xs text-[var(--fg-muted)]">
                Enter your name to join with today&apos;s timestamp (or choose your existing profile from the top-right switcher).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                required
                value={joinBannerName}
                onChange={(e) => setJoinBannerName(e.target.value)}
                placeholder="Your name..."
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm min-w-[160px]"
              />
              <button
                type="submit"
                disabled={joiningSelf}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {joiningSelf ? 'Joining…' : 'Join Trip'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 1: Overview & Live Balances */}
        <div
          role="tabpanel"
          aria-labelledby="tab-overview"
          hidden={activeTab !== 'overview'}
        >
          <div className="space-y-6">
            {/* Quick Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <span className="text-xs font-medium text-[var(--fg-muted)]">Total Spent</span>
                <p className="text-2xl font-extrabold font-mono-num mt-1">
                  {formatMinor(liveAnalytics.totalSpendMinor, snapshot.trip.base_currency)}
                </p>
                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                  {asOfDate ? `Through ${asOfDate}` : 'All recorded expenses'}
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <span className="text-xs font-medium text-[var(--fg-muted)]">Route Stops</span>
                <p className="text-2xl font-extrabold font-mono-num mt-1">
                  {snapshot.stops.length} stops
                </p>
                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5 truncate">
                  {snapshot.stops.map((s) => s.name).join(' → ')}
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <span className="text-xs font-medium text-[var(--fg-muted)]">Collaborators</span>
                <p className="text-2xl font-extrabold font-mono-num mt-1">
                  {snapshot.members.filter((m) => m.status === 'active').length} active
                </p>
                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                  {snapshot.members.length} total members
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <span className="text-xs font-medium text-[var(--fg-muted)]">Min Transfers</span>
                <p className="text-2xl font-extrabold font-mono-num mt-1 text-[var(--accent)]">
                  {liveAnalytics.simplifiedEdgeCount} payments
                </p>
                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                  Simplified from {liveAnalytics.unsimplifiedEdgeCount} IOUs
                </p>
              </div>
            </div>

            {/* Route Flow Pill Strip */}
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-[var(--fg)] flex items-center gap-2">
                  <MapIcon className="w-4 h-4 text-[var(--accent)]" />
                  Live Multi-Stop Route
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('route')}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Edit Route & Map →
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {snapshot.stops.map((s, idx) => {
                  const isLast = idx === snapshot.stops.length - 1;
                  const mode = s.mode_to_next || 'car';
                  const modeMeta = TRAVEL_MODE_META[mode];
                  return (
                    <div key={s.id} className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold">
                        <span className="w-4 h-4 rounded-full bg-[var(--fg)] text-[var(--bg)] text-[10px] flex items-center justify-center">
                          {idx + 1}
                        </span>
                        {s.name}
                      </span>
                      {!isLast && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg border ${modeMeta.bg}`}
                        >
                          <TravelModeGlyph mode={mode} className="w-3 h-3" />
                          {modeMeta.shortLabel}
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Running Live Balances + Time-Travel Date Filter */}
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--fg)] flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-[var(--accent)]" />
                    Live Running Net Balances
                  </h2>
                  <p className="text-xs text-[var(--fg-muted)]">
                    Who is owed vs. who owes at any point in the trip. Sum of net balances ={' '}
                    <span className="font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                      {formatMinor(liveAnalytics.invariantCheckSum, snapshot.trip.base_currency)}
                    </span>
                  </p>
                </div>

                {/* As-of Date Inspector */}
                <div className="flex items-center gap-2 text-xs">
                  <Clock className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
                  <label htmlFor="as-of-select" className="text-[var(--fg-muted)] font-medium">
                    Point in trip:
                  </label>
                  <select
                    id="as-of-select"
                    value={asOfDate || ''}
                    onChange={(e) => setAsOfDate(e.target.value || null)}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-medium min-h-[34px]"
                  >
                    <option value="">All Days (Latest)</option>
                    {fullAnalytics.dailyTrend.map((d) => (
                      <option key={d.date} value={d.date}>
                        {d.label} ({d.date})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {liveAnalytics.memberBalances.map((b) => {
                  const statusTone =
                    b.netMinor > 0
                      ? 'border-emerald-500/35 bg-emerald-500/8'
                      : b.netMinor < 0
                        ? 'border-rose-500/30 bg-rose-500/8'
                        : 'border-[var(--border)] bg-[var(--surface-muted)]';

                  return (
                    <div key={b.member.id} className={`rounded-2xl border p-4 space-y-2 ${statusTone}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[var(--fg)] flex items-center gap-2 truncate">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: b.member.avatar_color }}
                          />
                          <span className="truncate">{b.member.name}</span>
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)]">
                          {b.member.status === 'left' ? 'Left' : b.member.role === 'admin' ? 'Admin' : 'Active'}
                        </span>
                      </div>

                      <div>
                        <p
                          className={`text-xl font-extrabold font-mono-num ${
                            b.netMinor > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : b.netMinor < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-[var(--fg-muted)]'
                          }`}
                        >
                          {formatMinor(b.netMinor, snapshot.trip.base_currency, { signed: true })}
                        </p>
                        <p className="text-[11px] font-medium text-[var(--fg-muted)]">
                          {b.netMinor > 0
                            ? 'Owed to them'
                            : b.netMinor < 0
                              ? 'Owes the group'
                              : 'All settled'}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-[var(--border)]/60 flex justify-between text-[11px] font-mono-num text-[var(--fg-muted)]">
                        <span>Paid: {formatMinor(b.paidMinor, snapshot.trip.base_currency)}</span>
                        <span>Share: {formatMinor(b.consumedMinor, snapshot.trip.base_currency)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Quick Action Cards + Live Activity Log */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <section className="lg:col-span-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
                <h2 className="text-base font-bold text-[var(--fg)]">Quick Trip Actions</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={!actorMember || isClosed}
                    onClick={() => {
                      setEditingExpense(null);
                      setExpenseModalOpen(true);
                    }}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-left hover:border-[var(--accent)] transition disabled:opacity-45"
                  >
                    <Receipt className="w-4 h-4 text-[var(--accent)] mb-1.5" />
                    <div className="text-xs font-bold text-[var(--fg)]">Log Expense</div>
                    <div className="text-[11px] text-[var(--fg-muted)]">Equal, exact, or upfront fixed</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('route')}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-left hover:border-[var(--accent)] transition"
                  >
                    <MapIcon className="w-4 h-4 text-amber-600 mb-1.5" />
                    <div className="text-xs font-bold text-[var(--fg)]">Edit Route / Add Stop</div>
                    <div className="text-[11px] text-[var(--fg-muted)]">Insert stops & travel modes</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('members')}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-left hover:border-[var(--accent)] transition"
                  >
                    <Users className="w-4 h-4 text-blue-600 mb-1.5" />
                    <div className="text-xs font-bold text-[var(--fg)]">Manage Members</div>
                    <div className="text-[11px] text-[var(--fg-muted)]">Join links, leave dates & roles</div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      actorMember?.role === 'admin' && !isClosed
                        ? setCloseConfirmOpen(true)
                        : setActiveTab('settlement')
                    }
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-left hover:border-[var(--accent)] transition"
                  >
                    {actorMember?.role === 'admin' && !isClosed ? (
                      <Lock className="w-4 h-4 text-emerald-600 mb-1.5" />
                    ) : (
                      <BarChart3 className="w-4 h-4 text-emerald-600 mb-1.5" />
                    )}
                    <div className="text-xs font-bold text-[var(--fg)]">
                      {actorMember?.role === 'admin' && !isClosed ? 'Close & Settle Trip' : 'View Settlement'}
                    </div>
                    <div className="text-[11px] text-[var(--fg-muted)]">Charts & minimal payments</div>
                  </button>
                </div>
              </section>

              <section className="lg:col-span-7 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <h2 className="text-base font-bold text-[var(--fg)] flex items-center gap-2 mb-3">
                  <Activity className="w-4 h-4 text-[var(--accent)]" />
                  Collaborative Activity Log
                </h2>
                <ul className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
                  {snapshot.activity.length === 0 ? (
                    <li className="text-xs text-[var(--fg-muted)] py-6 text-center">
                      No activity yet.
                    </li>
                  ) : (
                    snapshot.activity.map((act) => (
                      <li
                        key={act.id}
                        className="flex items-start justify-between gap-3 text-xs py-1.5 border-b border-[var(--border)]/60 last:border-b-0"
                      >
                        <span className="text-[var(--fg)]">{act.summary}</span>
                        <span className="text-[10px] font-mono-num text-[var(--fg-muted)] shrink-0">
                          {new Date(act.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </div>
          </div>
        </div>

        {/* TAB 2: Route & Map */}
        <div role="tabpanel" aria-labelledby="tab-route" hidden={activeTab !== 'route'}>
          <RoutePlannerTab
            trip={snapshot.trip}
            stops={snapshot.stops}
            actorMember={actorMember}
            onInsertStop={handleInsertStop}
            onUpdateStop={handleUpdateStop}
            onReorderStops={handleReorderStops}
            onDeleteStop={handleDeleteStop}
            onGenerateAiGuide={handleGenerateAiGuide}
          />
        </div>

        {/* TAB 3: Expenses */}
        <div role="tabpanel" aria-labelledby="tab-expenses" hidden={activeTab !== 'expenses'}>
          <ExpensesTab
            trip={snapshot.trip}
            members={snapshot.members}
            stops={snapshot.stops}
            expenses={snapshot.expenses}
            splits={snapshot.splits}
            actorMember={actorMember}
            onAddExpense={() => {
              setEditingExpense(null);
              setExpenseModalOpen(true);
            }}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setExpenseModalOpen(true);
            }}
            onDeleteExpense={handleDeleteExpense}
          />
        </div>

        {/* TAB 4: Members & Roles */}
        <div role="tabpanel" aria-labelledby="tab-members" hidden={activeTab !== 'members'}>
          <MembersTab
            trip={snapshot.trip}
            members={snapshot.members}
            actorMember={actorMember}
            onlineNames={onlineNames}
            onSwitchIdentity={switchIdentity}
            onOpenInvite={() => setInviteOpen(true)}
            onJoinMember={handleJoin}
            onUpdateMember={handleUpdateMember}
          />
        </div>

        {/* TAB 5: Settlement & Analytics */}
        <div role="tabpanel" aria-labelledby="tab-settlement" hidden={activeTab !== 'settlement'}>
          <AnalyticsCharts
            trip={snapshot.trip}
            members={snapshot.members}
            expenses={snapshot.expenses}
            splits={snapshot.splits}
            analytics={fullAnalytics}
            actorMember={actorMember}
            onToggleSettled={handleToggleSettled}
            onCloseTrip={() => setCloseConfirmOpen(true)}
            onReopenTrip={handleReopenTrip}
          />
        </div>
      </main>

      {/* Modals */}
      {actorMember && (
        <ExpenseModal
          open={expenseModalOpen}
          onClose={() => {
            setExpenseModalOpen(false);
            setEditingExpense(null);
          }}
          trip={snapshot.trip}
          members={snapshot.members}
          stops={snapshot.stops}
          actorMember={actorMember}
          editingExpense={editingExpense}
          existingSplits={snapshot.splits}
          onSave={handleSaveExpense}
        />
      )}

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        tripName={snapshot.trip.name}
        joinCode={snapshot.trip.join_code}
      />

      <ModalDialog
        open={closeConfirmOpen}
        onClose={() => setCloseConfirmOpen(false)}
        title="Close Trip & Finalize Settlement?"
        subtitle="Lock expenses and route edits to produce the final end-of-trip cost report"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--fg-muted)]">
            Closing <strong>{snapshot.trip.name}</strong> locks the route and expenses and displays the official settlement plan ({fullAnalytics.simplifiedEdgeCount} minimal payments across{' '}
            {formatMinor(fullAnalytics.totalSpendMinor, snapshot.trip.base_currency)} total spend). You can still reopen it later as Trip Admin if someone discovers a missed receipt.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setCloseConfirmOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
            >
              Keep Active
            </button>
            <button
              type="button"
              disabled={closingTrip}
              onClick={handleCloseTrip}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {closingTrip ? 'Finalizing…' : 'Close Trip & Settle'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
