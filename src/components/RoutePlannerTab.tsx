'use client';

import {
  ArrowDown,
  ArrowUp,
  Clock,
  Edit3,
  GripVertical,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { estimateLegTravel } from '@/lib/tripsplit/geo';
import type { RouteStop, TravelMode, Trip, TripMember } from '@/lib/tripsplit/types';
import { ModalDialog } from './ModalDialog';
import { RouteMap } from './RouteMap';
import { TRAVEL_MODES, TRAVEL_MODE_META, TravelModeGlyph } from './TravelModeIcon';

interface RoutePlannerTabProps {
  trip: Trip;
  stops: RouteStop[];
  actorMember: TripMember | null;
  onInsertStop: (payload: {
    insertIndex: number;
    name: string;
    modeToNext: TravelMode;
    prevModeToNext?: TravelMode | null;
    arrivalAt?: string | null;
    departureAt?: string | null;
    durationHours?: number | null;
    notes?: string;
  }) => Promise<void>;
  onUpdateStop: (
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
  ) => Promise<void>;
  onReorderStops: (orderedStopIds: string[]) => Promise<void>;
  onDeleteStop: (stopId: string) => Promise<void>;
  onGenerateAiGuide: (stopId: string, forceRefresh?: boolean) => Promise<void>;
}

export function RoutePlannerTab({
  trip,
  stops,
  actorMember,
  onInsertStop,
  onUpdateStop,
  onReorderStops,
  onDeleteStop,
  onGenerateAiGuide,
}: RoutePlannerTabProps) {
  const [selectedStopId, setSelectedStopId] = useState<string | null>(stops[0]?.id ?? null);
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [editingStop, setEditingStop] = useState<RouteStop | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Insert / Edit form state
  const [stopName, setStopName] = useState('');
  const [modeToNext, setModeToNext] = useState<TravelMode>('car');
  const [prevMode, setPrevMode] = useState<TravelMode>('car');
  const [arrivalAt, setArrivalAt] = useState('');
  const [departureAt, setDepartureAt] = useState('');
  const [durationHours, setDurationHours] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const listRef = useRef<HTMLOListElement | null>(null);
  const isClosed = trip.status === 'closed';
  const canEdit = Boolean(actorMember) && !isClosed;

  const openInsertModal = (index: number) => {
    setInsertAt(index);
    setStopName('');
    const prevStop = index > 0 ? stops[index - 1] : null;
    setPrevMode(prevStop?.mode_to_next || 'car');
    setModeToNext('car');
    setArrivalAt('');
    setDepartureAt('');
    setDurationHours('');
    setNotes('');
  };

  const openEditModal = (stop: RouteStop) => {
    setEditingStop(stop);
    setStopName(stop.name);
    setModeToNext(stop.mode_to_next || 'car');
    setArrivalAt(stop.arrival_at || '');
    setDepartureAt(stop.departure_at || '');
    setDurationHours(stop.duration_hours != null ? String(stop.duration_hours) : '');
    setNotes(stop.notes || '');
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= stops.length) return;
    const next = [...stops];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setBusyId(moved.id);
    try {
      await onReorderStops(next.map((s) => s.id));
      setLiveAnnouncement(`Moved ${moved.name} to stop ${targetIndex + 1} of ${stops.length}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleInsertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (insertAt === null || !stopName.trim()) return;
    setSubmitting(true);
    try {
      await onInsertStop({
        insertIndex: insertAt,
        name: stopName.trim(),
        modeToNext,
        prevModeToNext: insertAt >= stops.length ? prevMode : undefined,
        arrivalAt: arrivalAt || null,
        departureAt: departureAt || null,
        durationHours: durationHours ? Number(durationHours) : null,
        notes: notes.trim(),
      });
      setInsertAt(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStop || !stopName.trim()) return;
    setSubmitting(true);
    try {
      await onUpdateStop(editingStop.id, {
        expectedVersion: editingStop.version,
        name: stopName.trim(),
        modeToNext: editingStop.order_index < stops.length - 1 ? modeToNext : null,
        arrivalAt: arrivalAt || null,
        departureAt: departureAt || null,
        durationHours: durationHours ? Number(durationHours) : null,
        notes: notes.trim(),
      });
      setEditingStop(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="visually-hidden" aria-live="polite">
        {liveAnnouncement}
      </div>

      {/* Interactive Leaflet Map */}
      <RouteMap
        stops={stops}
        selectedStopId={selectedStopId}
        onSelectStop={(id) => setSelectedStopId(id)}
      />

      {/* Route Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--fg)]">
            Multi-Stop Route ({stops.length} stops · {Math.max(0, stops.length - 1)} legs)
          </h2>
          <p className="text-xs text-[var(--fg-muted)]">
            Insert stops between any two cities, switch travel modes per leg, reorder via arrows or drag, or fetch AI stop recommendations.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => openInsertModal(Math.max(1, stops.length - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Stop
          </button>
        )}
      </div>

      {/* Stops Timeline */}
      <ol ref={listRef} className="space-y-3" aria-label="Trip route stops">
        {stops.map((stop, idx) => {
          const isLast = idx === stops.length - 1;
          const nextStop = !isLast ? stops[idx + 1] : null;
          const legEstimate =
            nextStop && stop.lat != null && stop.lng != null && nextStop.lat != null && nextStop.lng != null
              ? estimateLegTravel(
                  { lat: stop.lat, lng: stop.lng },
                  { lat: nextStop.lat, lng: nextStop.lng },
                  stop.mode_to_next
                )
              : null;

          const badgeLabel =
            stop.stop_kind === 'origin'
              ? 'Origin'
              : stop.stop_kind === 'destination'
                ? 'Destination'
                : `Stop #${idx + 1}`;
          const badgeColor =
            stop.stop_kind === 'origin'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : stop.stop_kind === 'destination'
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]';

          return (
            <li key={stop.id} className="space-y-2.5">
              {/* Stop Card */}
              <div
                onDragOver={(e) => {
                  if (!canEdit || dragIndex === null) return;
                  e.preventDefault();
                }}
                onDrop={async () => {
                  if (!canEdit || dragIndex === null || dragIndex === idx) {
                    setDragIndex(null);
                    return;
                  }
                  const reordered = [...stops];
                  const [item] = reordered.splice(dragIndex, 1);
                  reordered.splice(idx, 0, item);
                  setDragIndex(null);
                  await onReorderStops(reordered.map((s) => s.id));
                  setLiveAnnouncement(`Moved ${item.name} to position ${idx + 1}`);
                }}
                className={`rounded-2xl border p-4 transition ${
                  selectedStopId === stop.id
                    ? 'border-[var(--accent)] bg-[var(--surface)] shadow-md'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {canEdit && (
                      <button
                        type="button"
                        draggable
                        onDragStart={() => setDragIndex(idx)}
                        onDragEnd={() => setDragIndex(null)}
                        aria-label={`Drag to reorder ${stop.name}`}
                        className="drag-handle mt-1 p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)]"
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--fg)] text-[var(--bg)] text-xs font-bold">
                          {idx + 1}
                        </span>
                        <h3 className="text-base font-bold text-[var(--fg)]">
                          <button
                            type="button"
                            onClick={() => setSelectedStopId(stop.id)}
                            aria-pressed={selectedStopId === stop.id}
                            className="text-left hover:text-[var(--accent)] transition focus-visible:underline"
                          >
                            {stop.name}
                          </button>
                        </h3>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${badgeColor}`}>
                          {badgeLabel}
                        </span>
                        {stop.duration_hours != null && (
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)] bg-[var(--surface-muted)] px-2 py-0.5 rounded-full">
                            <Clock className="w-3 h-3" />
                            {stop.duration_hours}h stay
                          </span>
                        )}
                      </div>

                      {(stop.arrival_at || stop.departure_at) && (
                        <p className="text-xs text-[var(--fg-muted)] font-mono-num">
                          {stop.arrival_at ? `Arrive: ${stop.arrival_at.replace('T', ' ')}` : ''}
                          {stop.arrival_at && stop.departure_at ? ' · ' : ''}
                          {stop.departure_at ? `Depart: ${stop.departure_at.replace('T', ' ')}` : ''}
                        </p>
                      )}

                      {stop.notes && (
                        <p className="text-sm text-[var(--fg-muted)] leading-relaxed">{stop.notes}</p>
                      )}
                    </div>
                  </div>

                  {/* Stop Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={aiLoadingId === stop.id}
                      onClick={async () => {
                        setAiLoadingId(stop.id);
                        try {
                          await onGenerateAiGuide(stop.id, Boolean(stop.ai_guide));
                        } finally {
                          setAiLoadingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/20 transition disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiLoadingId === stop.id
                        ? 'Asking AI…'
                        : stop.ai_guide
                          ? 'Refresh AI Tips'
                          : 'AI Travel Tips'}
                    </button>

                    {canEdit && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0 || busyId === stop.id}
                          onClick={() => handleMove(idx, -1)}
                          aria-label={`Move ${stop.name} earlier`}
                          className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)] disabled:opacity-35"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isLast || busyId === stop.id}
                          onClick={() => handleMove(idx, 1)}
                          aria-label={`Move ${stop.name} later`}
                          className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)] disabled:opacity-35"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(stop)}
                          aria-label={`Edit ${stop.name}`}
                          className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {stops.length > 2 && (
                          <button
                            type="button"
                            disabled={busyId === stop.id}
                            onClick={async () => {
                              setBusyId(stop.id);
                              try {
                                await onDeleteStop(stop.id);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            aria-label={`Remove ${stop.name}`}
                            className="p-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* AI Concierge Guide Panel */}
                {stop.ai_guide && (
                  <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        AI Stop Concierge ({stop.ai_guide.source === 'gemini' ? 'Gemini AI' : 'Smart Travel Guide'})
                      </span>
                      <span className="text-[var(--fg-muted)]">{stop.ai_guide.bestTimeToVisit}</span>
                    </div>

                    {stop.ai_guide.estimatedTravelFromPrev && (
                      <p className="text-xs text-[var(--fg)] bg-[var(--surface)] rounded-lg px-3 py-2 border border-[var(--border)]">
                        <strong>Journey estimate:</strong> {stop.ai_guide.estimatedTravelFromPrev}
                      </p>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-[var(--fg)] flex items-center gap-1.5 mb-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[var(--accent)]" /> Places to Visit
                        </p>
                        <ul className="space-y-1 text-[var(--fg-muted)]">
                          {stop.ai_guide.placesToVisit.map((p, i) => (
                            <li key={i}>
                              <strong className="text-[var(--fg)]">{p.name}:</strong> {p.highlight}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="font-semibold text-[var(--fg)] flex items-center gap-1.5 mb-1.5">
                          <Utensils className="w-3.5 h-3.5 text-amber-600" /> Must-Try Local Food
                        </p>
                        <ul className="space-y-1 text-[var(--fg-muted)]">
                          {stop.ai_guide.localFood.map((f, i) => (
                            <li key={i}>
                              <strong className="text-[var(--fg)]">{f.dish}:</strong> {f.note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <p className="text-[11px] text-[var(--fg-muted)] border-t border-[var(--border)] pt-2">
                      <strong>Group Tip:</strong> {stop.ai_guide.budgetTip}
                    </p>
                  </div>
                )}
              </div>

              {/* Journey Leg Connector + Mode Switcher + Insert Mid-Route Button */}
              {!isLast && nextStop && (
                <div className="ml-4 sm:ml-8 pl-4 border-l-2 border-dashed border-[var(--border-strong)] py-1.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[var(--fg-muted)]">
                      {stop.name} → {nextStop.name}
                    </span>
                    {legEstimate?.distanceKm && (
                      <span className="text-[11px] font-mono-num px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--fg-muted)]">
                        ~{legEstimate.distanceKm} km · {legEstimate.durationLabel}
                      </span>
                    )}

                    {/* Travel Mode Pill Selector */}
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Travel mode from ${stop.name} to ${nextStop.name}`}>
                      {TRAVEL_MODES.map((mode) => {
                        const meta = TRAVEL_MODE_META[mode];
                        const active = (stop.mode_to_next || 'car') === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            disabled={!canEdit || busyId === `${stop.id}-${mode}`}
                            onClick={async () => {
                              if (active) return;
                              setBusyId(`${stop.id}-${mode}`);
                              try {
                                await onUpdateStop(stop.id, {
                                  expectedVersion: stop.version,
                                  modeToNext: mode,
                                });
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                              active
                                ? `${meta.bg} font-semibold shadow-xs`
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                            } disabled:opacity-60`}
                          >
                            <TravelModeGlyph mode={mode} className="w-3.5 h-3.5" />
                            <span>{meta.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openInsertModal(idx + 1)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-dashed border-[var(--accent)] text-[var(--accent)] text-xs font-semibold hover:bg-[var(--accent-soft)] transition self-start lg:self-auto shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Insert stop between
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {/* Insert Stop Modal */}
      <ModalDialog
        open={insertAt !== null}
        onClose={() => setInsertAt(null)}
        title="Add Route Stop"
        subtitle={
          insertAt !== null && insertAt > 0 && insertAt < stops.length
            ? `Inserting between ${stops[insertAt - 1]?.name} and ${stops[insertAt]?.name}`
            : 'Add a destination or intermediate stop to the shared itinerary'
        }
      >
        <form onSubmit={handleInsertSubmit} className="space-y-4">
          <div>
            <label htmlFor="insert-position" className="block text-sm font-semibold mb-1">
              Insert Position in Route
            </label>
            <select
              id="insert-position"
              value={insertAt ?? Math.max(1, stops.length - 1)}
              onChange={(e) => setInsertAt(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-2 text-sm"
            >
              <option value={0}>At start (before {stops[0]?.name})</option>
              {stops.slice(0, -1).map((s, i) => (
                <option key={s.id} value={i + 1}>
                  Between {s.name} and {stops[i + 1]?.name}
                </option>
              ))}
              <option value={stops.length}>At end (after {stops[stops.length - 1]?.name})</option>
            </select>
          </div>

          <div>
            <label htmlFor="insert-stop-name" className="block text-sm font-semibold mb-1">
              City or Stop Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="insert-stop-name"
              type="text"
              required
              autoFocus
              value={stopName}
              onChange={(e) => setStopName(e.target.value)}
              placeholder="e.g., Ajmer, Jodhpur, Rishikesh"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
            />
          </div>

          {insertAt !== null && insertAt >= stops.length && (
            <div>
              <label htmlFor="insert-prev-mode" className="block text-sm font-semibold mb-1">
                Travel Mode from {stops[stops.length - 1]?.name}
              </label>
              <select
                id="insert-prev-mode"
                value={prevMode}
                onChange={(e) => setPrevMode(e.target.value as TravelMode)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
              >
                {TRAVEL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {TRAVEL_MODE_META[m].label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {insertAt !== null && insertAt < stops.length && (
            <div>
              <label htmlFor="insert-next-mode" className="block text-sm font-semibold mb-1">
                Travel Mode to {stops[insertAt]?.name}
              </label>
              <select
                id="insert-next-mode"
                value={modeToNext}
                onChange={(e) => setModeToNext(e.target.value as TravelMode)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
              >
                {TRAVEL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {TRAVEL_MODE_META[m].label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="insert-arrival" className="block text-sm font-semibold mb-1">
                Planned Arrival
              </label>
              <input
                id="insert-arrival"
                type="datetime-local"
                value={arrivalAt}
                onChange={(e) => setArrivalAt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="insert-departure" className="block text-sm font-semibold mb-1">
                Planned Departure
              </label>
              <input
                id="insert-departure"
                type="datetime-local"
                value={departureAt}
                onChange={(e) => setDepartureAt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="insert-duration" className="block text-sm font-semibold mb-1">
                Stay Duration (hours)
              </label>
              <input
                id="insert-duration"
                type="number"
                min="0"
                step="0.5"
                value={durationHours}
                onChange={(e) => setDurationHours(e.target.value)}
                placeholder="e.g., 5"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="insert-notes" className="block text-sm font-semibold mb-1">
              Notes
            </label>
            <textarea
              id="insert-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Train number, hotel check-in details, must-visit spots..."
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setInsertAt(null)}
              className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting ? 'Adding Stop…' : 'Save Stop'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Stop Modal */}
      <ModalDialog
        open={editingStop !== null}
        onClose={() => setEditingStop(null)}
        title={`Edit Stop: ${editingStop?.name ?? ''}`}
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <div>
            <label htmlFor="edit-stop-name" className="block text-sm font-semibold mb-1">
              Stop Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="edit-stop-name"
              type="text"
              required
              autoFocus
              value={stopName}
              onChange={(e) => setStopName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
            />
          </div>

          {editingStop && editingStop.order_index < stops.length - 1 && (
            <div>
              <label htmlFor="edit-stop-mode" className="block text-sm font-semibold mb-1">
                Travel Mode to Next Stop
              </label>
              <select
                id="edit-stop-mode"
                value={modeToNext}
                onChange={(e) => setModeToNext(e.target.value as TravelMode)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
              >
                {TRAVEL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {TRAVEL_MODE_META[m].label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-arrival" className="block text-sm font-semibold mb-1">
                Planned Arrival
              </label>
              <input
                id="edit-arrival"
                type="datetime-local"
                value={arrivalAt}
                onChange={(e) => setArrivalAt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="edit-departure" className="block text-sm font-semibold mb-1">
                Planned Departure
              </label>
              <input
                id="edit-departure"
                type="datetime-local"
                value={departureAt}
                onChange={(e) => setDepartureAt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-duration" className="block text-sm font-semibold mb-1">
              Stay Duration (hours)
            </label>
            <input
              id="edit-duration"
              type="number"
              min="0"
              step="0.5"
              value={durationHours}
              onChange={(e) => setDurationHours(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="edit-notes" className="block text-sm font-semibold mb-1">
              Notes
            </label>
            <textarea
              id="edit-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingStop(null)}
              className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting ? 'Saving…' : 'Update Stop'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
