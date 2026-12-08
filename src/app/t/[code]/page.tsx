import Link from 'next/link';
import { TripWorkspaceClient } from '@/components/TripWorkspaceClient';
import { getTripSnapshotByCode, seedRajasthanTrip } from '@/lib/tripsplit/trip-service';

export const dynamic = 'force-dynamic';

export default async function TripPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ memberId?: string }>;
}) {
  const { code } = await params;
  const { memberId } = await searchParams;
  const normalized = code.trim().toUpperCase();

  let snapshot = await getTripSnapshotByCode(normalized);
  if (!snapshot && normalized === 'RAJDEMO') {
    snapshot = await seedRajasthanTrip('RAJDEMO', true);
  }

  if (!snapshot) {
    return (
      <main className="min-h-dvh flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-600 flex items-center justify-center mx-auto font-bold text-lg">
            ?
          </div>
          <h1 className="text-xl font-extrabold text-[var(--fg)]">Trip Not Found</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            No trip matched join code <code className="font-mono-num font-bold">{normalized}</code>. Double-check the invite link or create a new trip.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              href="/"
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)]"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const defaultMemberId =
    memberId ??
    (snapshot.trip.is_demo
      ? snapshot.members.find((m) => m.role === 'admin')?.id ?? snapshot.members[0]?.id ?? null
      : null);

  return <TripWorkspaceClient initialSnapshot={snapshot} initialMemberId={defaultMemberId} />;
}
