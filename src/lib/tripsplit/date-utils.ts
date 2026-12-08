/**
 * Returns today's calendar date (YYYY-MM-DD) in the local wall-clock timezone
 * without UTC off-by-one drift near midnight.
 */
export function todayLocalIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Adds whole calendar days to a YYYY-MM-DD string without local DST/UTC drift.
 */
export function addDaysLocalIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  if (!y || !m || !d) return baseIso;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
