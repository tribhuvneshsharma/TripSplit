'use client';

import {
  CalendarClock,
  Crown,
  Share2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatUtcTime, todayLocalIso } from '@/lib/tripsplit/date-utils';
import type { MemberRole, MemberStatus, Trip, TripMember } from '@/lib/tripsplit/types';
import { ModalDialog } from './ModalDialog';

interface MembersTabProps {
  trip: Trip;
  members: TripMember[];
  actorMember: TripMember | null;
  onlineNames: string[];
  onSwitchIdentity: (member: TripMember) => void;
  onOpenInvite: () => void;
  onJoinMember: (payload: { name: string; joinedDate?: string }) => Promise<void>;
  onUpdateMember: (
    targetMemberId: string,
    payload: {
      status?: MemberStatus;
      role?: MemberRole;
      joinedDate?: string;
      leftDate?: string;
    }
  ) => Promise<void>;
}

export function MembersTab({
  trip,
  members,
  actorMember,
  onlineNames,
  onSwitchIdentity,
  onOpenInvite,
  onJoinMember,
  onUpdateMember,
}: MembersTabProps) {
  const [joinName, setJoinName] = useState('');
  const [joinDate, setJoinDate] = useState(trip.start_date);

  useEffect(() => {
    const localToday = todayLocalIso();
    setJoinDate(
      localToday >= trip.start_date && localToday <= trip.end_date ? localToday : trip.start_date
    );
  }, [trip.start_date, trip.end_date]);
  const [joining, setJoining] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [timelineTarget, setTimelineTarget] = useState<TripMember | null>(null);
  const [editJoinDate, setEditJoinDate] = useState('');
  const [editLeaveDate, setEditLeaveDate] = useState('');

  const isAdmin = actorMember?.role === 'admin';
  const isClosed = trip.status === 'closed';

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinName.trim()) return;
    setJoining(true);
    try {
      await onJoinMember({ name: joinName.trim(), joinedDate: joinDate });
      setJoinName('');
    } finally {
      setJoining(false);
    }
  };

  const handleSaveTimeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timelineTarget) return;
    setBusyId(timelineTarget.id);
    try {
      await onUpdateMember(timelineTarget.id, {
        joinedDate: editJoinDate || undefined,
        status: editLeaveDate ? 'left' : 'active',
        leftDate: editLeaveDate || undefined,
      });
      setTimelineTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Invite */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--fg)]">
            Trip Members & Participation Timeline ({members.length})
          </h2>
          <p className="text-xs text-[var(--fg-muted)]">
            Late joiners are protected from earlier expenses; departed members are excluded from expenses after their exit date/time.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenInvite}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] transition shadow-sm shrink-0"
        >
          <Share2 className="w-4 h-4" />
          Share Link / QR ({trip.join_code})
        </button>
      </div>

      {/* Quick Join / Add Collaborator Bar */}
      {!isClosed && (
        <form
          onSubmit={handleAddMember}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
        >
          <div className="flex-1">
            <label htmlFor="quick-join-name" className="block text-xs font-semibold mb-1">
              Join Trip or Add Mid-Trip Collaborator
            </label>
            <input
              id="quick-join-name"
              type="text"
              required
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              placeholder="Friend's name (e.g., Neha)"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-2 text-sm"
            />
          </div>
          <div className="sm:w-44">
            <label htmlFor="quick-join-date" className="block text-xs font-semibold mb-1">
              Join Date
            </label>
            <input
              id="quick-join-date"
              type="date"
              value={joinDate}
              onChange={(e) => setJoinDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={joining}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <UserPlus className="w-4 h-4" />
            {joining ? 'Joining…' : 'Join / Add Member'}
          </button>
        </form>
      )}

      {/* Member Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {members.map((m) => {
          const isMe = actorMember?.id === m.id;
          const isOnline = onlineNames.includes(m.name);

          return (
            <div
              key={m.id}
              className={`rounded-2xl border p-4 space-y-3 transition ${
                isMe
                  ? 'border-[var(--accent)] bg-[var(--surface)] shadow-sm'
                  : 'border-[var(--border)] bg-[var(--surface)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0 relative"
                    style={{ backgroundColor: m.avatar_color }}
                  >
                    {m.name.slice(0, 2).toUpperCase()}
                    {isOnline && (
                      <span
                        title="Currently viewing live"
                        className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--surface)]"
                      />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-[var(--fg)]">{m.name}</h3>
                      {isMe && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent)] text-white">
                          Acting as You
                        </span>
                      )}
                      {m.role === 'admin' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300">
                          <Crown className="w-3 h-3" />
                          Trip Admin
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--fg-muted)]">
                          Member
                        </span>
                      )}
                      {m.status === 'left' ? (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300">
                          Left / Inactive
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[var(--fg-muted)] mt-1 font-mono-num">
                      Joined: {m.joined_date} ({formatUtcTime(m.joined_at)})
                      {m.left_date ? ` · Left: ${m.left_date}` : ''}
                    </p>
                  </div>
                </div>

                {!isMe && (
                  <button
                    type="button"
                    onClick={() => onSwitchIdentity(m)}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition shrink-0"
                  >
                    Switch to {m.name}
                  </button>
                )}
              </div>

              {isAdmin && (
                <div className="pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                  {m.status === 'active' ? (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={async () => {
                        setBusyId(m.id);
                        try {
                          const today = todayLocalIso();
                          await onUpdateMember(m.id, {
                            status: 'left',
                            leftDate: today >= m.joined_date ? today : m.joined_date,
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/20 disabled:opacity-40"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      Mark Left / Inactive
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={async () => {
                        setBusyId(m.id);
                        try {
                          await onUpdateMember(m.id, { status: 'active' });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 disabled:opacity-40"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Reactivate
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setTimelineTarget(m);
                      setEditJoinDate(m.joined_date);
                      setEditLeaveDate(m.left_date || '');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-medium hover:border-[var(--border-strong)]"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Adjust Dates
                  </button>

                  {m.id !== actorMember?.id && (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={async () => {
                        setBusyId(m.id);
                        try {
                          await onUpdateMember(m.id, {
                            role: m.role === 'admin' ? 'member' : 'admin',
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-medium hover:border-[var(--border-strong)]"
                    >
                      <Crown className="w-3.5 h-3.5" />
                      {m.role === 'admin' ? 'Demote to Member' : 'Make Admin'}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Adjust Member Dates Modal */}
      <ModalDialog
        open={timelineTarget !== null}
        onClose={() => setTimelineTarget(null)}
        title={`Participation Dates: ${timelineTarget?.name ?? ''}`}
        subtitle="Adjust join date or exit date to control default expense inclusion"
      >
        <form onSubmit={handleSaveTimeline} className="space-y-4">
          <div>
            <label htmlFor="tl-join" className="block text-sm font-semibold mb-1">
              Joined Date
            </label>
            <input
              id="tl-join"
              type="date"
              required
              value={editJoinDate}
              onChange={(e) => setEditJoinDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="tl-leave" className="block text-sm font-semibold mb-1">
              Left / Exit Date (leave blank if active)
            </label>
            <input
              id="tl-leave"
              type="date"
              value={editLeaveDate}
              min={editJoinDate}
              onChange={(e) => setEditLeaveDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTimelineTarget(null)}
              className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId !== null}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              Save Dates
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
