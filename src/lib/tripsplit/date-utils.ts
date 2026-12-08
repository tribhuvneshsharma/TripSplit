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
