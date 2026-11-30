/** Date-only arithmetic in UTC (no time zones, no DST). Inputs are ISO yyyy-mm-dd confirmed by the user. */
export const parseDay = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]! ? d : null;
};
export const fmt = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);
export const addMonths = (d: Date, n: number): Date => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d.getUTCDate(), last));
  return t;
};
export const addYears = (d: Date, n: number): Date => addMonths(d, 12 * n);
export const diffDays = (a: Date, b: Date): number => Math.round((b.getTime() - a.getTime()) / 86_400_000);
/** Moves Sat/Sun forward to Monday. Public holidays are NOT known and are not applied. */
export const nextWeekday = (d: Date): Date => { const w = d.getUTCDay(); return w === 6 ? addDays(d, 2) : w === 0 ? addDays(d, 1) : d; };
