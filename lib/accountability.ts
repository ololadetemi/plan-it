// Shared by the server and the planner: which day it is for an account, and the two nudge triggers.
export const STALL_AT = 3;     // a task moved this many times counts as stuck
export const INACTIVE_AT = 3;  // weekdays without activity before the inactivity nudge

/** YYYY-MM-DD for an instant, in an IANA time zone. */
export function dateInTz(d: Date, tz: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
  catch { return d.toISOString().slice(0, 10); }
}

const utc = (ymd: string) => { const [y, m, d] = ymd.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export const isWeekday = (ymd: string) => { const w = new Date(utc(ymd)).getUTCDay(); return w !== 0 && w !== 6; };

/** Whole weekdays that passed with no activity: days after `last` and before `today`, skipping Saturday and Sunday. */
export function inactiveWeekdays(last: string, today: string): number {
  let n = 0;
  for (let t = utc(last) + 86400000, end = utc(today), i = 0; t < end && i < 400; t += 86400000, i++) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

export const isInactive = (last: string | null | undefined, today: string) =>
  !!last && isWeekday(today) && inactiveWeekdays(last, today) >= INACTIVE_AT;

type T = { done: boolean; movedCount?: number; date: string };
/** Open tasks that have been pushed back too many times, most-moved first. */
export const stalled = <X extends T>(tasks: X[]): X[] =>
  tasks.filter((t) => !t.done && (t.movedCount ?? 0) >= STALL_AT)
    .sort((a, b) => (b.movedCount ?? 0) - (a.movedCount ?? 0) || a.date.localeCompare(b.date));
