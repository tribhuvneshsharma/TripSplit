'use client';

import {
  ArrowRight,
  CheckCircle2,
  Compass,
  GitBranch,
  KeyRound,
  MapPin,
  Plus,
  Route,
  ShieldCheck,
  Sparkles,
  Split,
  Users,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SUPPORTED_CURRENCIES } from '@/lib/tripsplit/currency';
import { addDaysLocalIso, todayLocalIso } from '@/lib/tripsplit/date-utils';
import type { TravelMode } from '@/lib/tripsplit/types';
import { ModalDialog } from './ModalDialog';
import { ThemeToggle } from './ThemeToggle';
import { TRAVEL_MODES, TRAVEL_MODE_META } from './TravelModeIcon';

export function LandingClient() {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState<'shared' | 'fresh' | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Create Trip Form
  const [tripName, setTripName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    const t = todayLocalIso();
    setStartDate(t);
    setEndDate(addDaysLocalIso(t, 5));
  }, []);
  const [baseCurrency, setBaseCurrency] = useState('INR');
  const [initialMode, setInitialMode] = useState<TravelMode>('train');
  const [extraStops, setExtraStops] = useState<{ name: string; modeToNext: TravelMode }[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const launchDemo = async (fresh: boolean) => {
    setDemoLoading(fresh ? 'fresh' : 'shared');
    try {
      const res = await fetch(`/api/trips/demo${fresh ? '?fresh=1' : ''}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not launch demo');
      if (data.adminMemberId) {
        localStorage.setItem(`tripsplit-member-${data.trip.id}`, data.adminMemberId);
      }
      router.push(`/t/${encodeURIComponent(data.joinCode)}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Failed to start demo');
      setDemoLoading(null);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const cleanCode = joinCode.trim().toUpperCase();
    if (!cleanCode) {
      setJoinError('Enter a trip join code.');
      return;
    }
    setJoining(true);
    try {
      if (joinName.trim()) {
        const res = await fetch(`/api/trips/${encodeURIComponent(cleanCode)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: joinName.trim() }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not join trip');
        localStorage.setItem(`tripsplit-member-${data.trip.id}`, data.member.id);
      } else {
        const check = await fetch(`/api/trips/${encodeURIComponent(cleanCode)}`);
        if (!check.ok) {
          const errData = await check.json().catch(() => ({}));
          throw new Error(errData.error || `Trip "${cleanCode}" not found`);
        }
      }
      router.push(`/t/${encodeURIComponent(cleanCode)}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Trip not found');
      setJoining(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (endDate < startDate) {
      setCreateError('End date must be on or after start date.');
      return;
    }

    setCreating(true);
    try {
      const cleanedStops = extraStops.filter((s) => s.name.trim().length > 0);
      const res = await fetch('/api/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: tripName.trim(),
          adminName: adminName.trim(),
          origin: origin.trim(),
          destination: destination.trim(),
          startDate,
          endDate,
          baseCurrency,
          initialMode,
          intermediateStops: cleanedStops,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create trip');
      if (data.member?.id && data.trip?.id) {
        localStorage.setItem(`tripsplit-member-${data.trip.id}`, data.member.id);
      }
      router.push(`/t/${encodeURIComponent(data.trip.join_code)}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create trip');
      setCreating(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Navbar */}
      <nav className="border-b border-[var(--border)] bg-[var(--surface)]/85 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[var(--accent)] text-white font-display font-extrabold flex items-center justify-center shadow-xs">
              TS
            </span>
            <div>
              <span className="font-display font-extrabold text-lg tracking-tight text-[var(--fg)]">
                TripSplit
              </span>
              <span className="hidden sm:inline ml-2 text-xs font-medium px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                Realtime Group Trip & Settlement
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Create Trip
            </button>
            <ThemeToggle />
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-10 sm:py-14 space-y-14">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--fg-muted)]">
              <Compass className="w-3.5 h-3.5 text-[var(--accent)]" />
              Plan · Collaborate · Track · Settle
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-[var(--fg)]">
              Group trips have many stops.{' '}
              <span className="text-[var(--accent)]">Settling up shouldn&apos;t take hours.</span>
            </h1>

            <p className="text-base sm:text-lg text-[var(--fg-muted)] leading-relaxed max-w-2xl">
              Plan multi-stop itineraries with per-leg travel modes, collaborate live with friends who join mid-trip or leave early, and settle with mathematically minimal payments—zero floating-point drift.
            </p>

            {/* Primary CTA Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => launchDemo(false)}
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-[var(--accent)] text-white font-semibold text-sm sm:text-base hover:bg-[var(--accent-hover)] transition shadow-md disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                {demoLoading === 'shared'
                  ? 'Opening Demo…'
                  : 'Launch Live Demo (Rajasthan Trip)'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => launchDemo(true)}
                className="inline-flex items-center gap-2 px-4 py-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] font-semibold text-sm hover:border-[var(--accent)] transition disabled:opacity-60"
              >
                {demoLoading === 'fresh' ? 'Creating Sandbox…' : 'New Rajasthan Sandbox'}
              </button>

              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--fg)] font-semibold text-sm hover:border-[var(--fg)] transition"
              >
                <Plus className="w-4 h-4" />
                Create Custom Trip
              </button>
            </div>

            {/* Join Existing Trip Form */}
            <form
              onSubmit={handleJoinSubmit}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3 max-w-xl"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--fg-muted)] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
                Already have a trip code or invite?
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. RAJDEMO)"
                  aria-label="Trip Join Code"
                  className="sm:w-52 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-2 text-sm font-mono-num font-bold uppercase"
                />
                <input
                  type="text"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Your Name (optional to preview)"
                  aria-label="Your Name"
                  className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={joining}
                  className="px-4 py-2 rounded-xl bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {joining ? 'Joining…' : 'Open Trip'}
                </button>
              </div>
              {joinError && <p className="text-xs text-rose-600 font-medium">{joinError}</p>}
            </form>
          </div>

          {/* Right Preview Card: Live Rajasthan Scenario Snapshot */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-lg space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                    Pre-Filled Scenario Preview
                  </span>
                  <h2 className="text-lg font-extrabold text-[var(--fg)]">
                    Rajasthan Heritage Loop
                  </h2>
                </div>
                <span className="text-xs font-mono-num font-bold px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
                  RAJDEMO
                </span>
              </div>

              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
                <div className="font-semibold text-[var(--fg)] flex items-center gap-1.5">
                  <Route className="w-4 h-4 text-[var(--accent)]" />
                  Delhi (Train) → Jaipur (Cab) → Ajmer* → Pushkar (Bus) → Udaipur
                </div>
                <p className="text-[var(--fg-muted)]">
                  *Ajmer inserted mid-trip on Day 3 between Jaipur and Pushkar.
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--fg-muted)]">Day 1 · Jaipur Hotel (Upfront Fixed)</span>
                  <span className="font-mono-num font-bold">₹9,000 (3 people)</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--fg-muted)]">Day 2 · Jaipur Dinner (Riya paid)</span>
                  <span className="font-mono-num font-bold">₹2,400 (3 people)</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--fg-muted)]">Day 4 · Neha joins via invite link</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Days 1–3 skipped!
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-[var(--fg-muted)]">Day 4 · Pushkar Scooters (Karan paid)</span>
                  <span className="font-mono-num font-bold">₹1,200 (4 people)</span>
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--accent-soft)] p-3.5 flex items-center justify-between">
                <div className="text-xs">
                  <strong className="text-[var(--accent)] block">Deterministic Exact Math</strong>
                  <span className="text-[var(--fg-muted)]">
                    Integer paise ledger · Circular debt elimination
                  </span>
                </div>
                <CheckCircle2 className="w-5 h-5 text-[var(--accent)] shrink-0" />
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: GitBranch,
              title: 'Multi-Stop Route & Map',
              desc: 'Insert stops anywhere mid-route, drag/move reorder, set car/bus/train/flight/bike/walk per leg, and inspect on Leaflet map.',
            },
            {
              icon: Users,
              title: 'Mid-Trip Join & Exit Rules',
              desc: 'Records exact join timestamps & exit dates. Late joiners and early leavers are automatically excluded outside their stay.',
            },
            {
              icon: Split,
              title: 'Exact Paise/Cent Splits',
              desc: 'Equal, Exact, and Upfront Fixed splits computed in integer minor units so splits always add up to the exact total.',
            },
            {
              icon: ShieldCheck,
              title: 'Min-Transfer Settlement',
              desc: 'Eliminates circular A→B→C→A debts, visualizes raw vs. simplified IOUs, exports CSV, and syncs live via Supabase Realtime.',
            },
          ].map((feat) => (
            <div
              key={feat.title}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2.5"
            >
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                <feat.icon className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-[var(--fg)]">{feat.title}</h3>
              <p className="text-xs text-[var(--fg-muted)] leading-relaxed">{feat.desc}</p>
            </div>
          ))}
        </section>
      </main>

      {/* Create Trip Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a New Collaborative Trip"
        subtitle="Set up your route, base currency, and Trip Admin profile"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && (
            <div role="alert" className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="c-name" className="block text-sm font-semibold mb-1">
                Trip Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="c-name"
                type="text"
                required
                autoFocus
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                placeholder="e.g., Himachal Backpacking"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="c-admin" className="block text-sm font-semibold mb-1">
                Your Name (Trip Admin) <span className="text-rose-500">*</span>
              </label>
              <input
                id="c-admin"
                type="text"
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="e.g., Aman"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="c-origin" className="block text-sm font-semibold mb-1">
                Origin City <span className="text-rose-500">*</span>
              </label>
              <input
                id="c-origin"
                type="text"
                required
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="e.g., Delhi"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="c-dest" className="block text-sm font-semibold mb-1">
                Final Destination <span className="text-rose-500">*</span>
              </label>
              <input
                id="c-dest"
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g., Manali"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          {/* Optional Intermediate Stops during setup */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--fg)] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[var(--accent)]" />
                Intermediate Stops (Optional — can also add/reorder later)
              </span>
              <button
                type="button"
                onClick={() =>
                  setExtraStops((prev) => [...prev, { name: '', modeToNext: 'car' }])
                }
                className="text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                + Add Stop
              </button>
            </div>
            {extraStops.map((st, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={st.name}
                  onChange={(e) =>
                    setExtraStops((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                    )
                  }
                  placeholder={`Intermediate stop #${idx + 1}`}
                  className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs"
                />
                <select
                  value={st.modeToNext}
                  onChange={(e) =>
                    setExtraStops((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, modeToNext: e.target.value as TravelMode } : item
                      )
                    )
                  }
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                >
                  {TRAVEL_MODES.map((m) => (
                    <option key={m} value={m}>
                      {TRAVEL_MODE_META[m].shortLabel}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setExtraStops((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-xs text-rose-600 px-2 py-1"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="c-start" className="block text-xs font-semibold mb-1">
                Start Date
              </label>
              <input
                id="c-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="c-end" className="block text-xs font-semibold mb-1">
                End Date
              </label>
              <input
                id="c-end"
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="c-curr" className="block text-xs font-semibold mb-1">
                Base Currency
              </label>
              <select
                id="c-curr"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              >
                {Object.values(SUPPORTED_CURRENCIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol.trim()})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="c-mode" className="block text-xs font-semibold mb-1">
              Initial Travel Mode from Origin
            </label>
            <select
              id="c-mode"
              value={initialMode}
              onChange={(e) => setInitialMode(e.target.value as TravelMode)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            >
              {TRAVEL_MODES.map((m) => (
                <option key={m} value={m}>
                  {TRAVEL_MODE_META[m].label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {creating ? 'Creating Trip…' : 'Create Trip & Get Invite Link'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
