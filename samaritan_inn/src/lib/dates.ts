/**
 * Shows a calendar date that a resident picked on a form (Week of, Today's Date,
 * Signature Date).
 *
 * The forms send these as "YYYY-MM-DD", which the database stores as midnight UTC
 * on that day. Formatting in the viewer's own timezone would show the day before
 * anywhere west of UTC (12/14 became 12/13 in Texas), so format in UTC instead.
 *
 * Use this only for picked dates. Real moments in time, like when a form was
 * submitted, should keep using the viewer's timezone.
 */
export function formatPickedDate(value: string | Date): string {
  return new Date(value).toLocaleDateString(undefined, { timeZone: 'UTC' });
}

/**
 * Today's date as "YYYY-MM-DD" in the user's own timezone, for pre-filling date
 * fields. (`new Date().toISOString()` gives the UTC date, which is already
 * tomorrow after 6 pm in Texas.)
 */
export function todayISODate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
