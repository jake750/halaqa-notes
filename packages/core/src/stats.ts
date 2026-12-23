import type { ReviewLogEntry, ReviewState } from './fsrs';

const DAY = 86_400_000;

/**
 * Local midnight for the day containing `t`. Without `tzOffsetMinutes` (Date#getTimezoneOffset)
 * it follows the device's own time zone, including the days when the clocks change.
 */
export function startOfDay(t: number, tzOffsetMinutes?: number): number {
  return startOfDayIndex(dayIndex(t, tzOffsetMinutes), tzOffsetMinutes);
}

/**
 * Calendar day of `t` as a counter: the next day is always +1. Days are not always 24 hours
 * long (the clocks change twice a year), so day arithmetic is done on this number, never on
 * timestamps.
 */
export function dayIndex(t: number, tzOffsetMinutes = new Date(t).getTimezoneOffset()): number {
  return Math.floor((t - tzOffsetMinutes * 60_000) / DAY);
}

function startOfDayIndex(index: number, tzOffsetMinutes?: number): number {
  if (tzOffsetMinutes !== undefined) return index * DAY + tzOffsetMinutes * 60_000;
  const utc = new Date(index * DAY);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate()).getTime();
}

export interface DayCount {
  day: number;
  count: number;
}

export function reviewsPerDay(log: readonly ReviewLogEntry[], now: number, days: number, tz?: number): DayCount[] {
  const first = dayIndex(now, tz) - days + 1;
  const out: DayCount[] = [];
  for (let i = 0; i < days; i++) out.push({ day: startOfDayIndex(first + i, tz), count: 0 });
  const from = out[0]?.day ?? now;
  for (const entry of log) {
    if (entry.at < from) continue;
    const slot = out[dayIndex(entry.at, tz) - first];
    if (slot) slot.count++;
  }
  return out;
}

/** Consecutive days with at least one review, counting today only if it already has one. */
export function streak(log: readonly ReviewLogEntry[], now: number, tz?: number): number {
  const days = new Set(log.map((l) => dayIndex(l.at, tz)));
  let day = dayIndex(now, tz);
  if (!days.has(day)) day--;
  let count = 0;
  while (days.has(day)) {
    count++;
    day--;
  }
  return count;
}

/** Share of review-state answers in the window that were not "Again" (true retention). */
export function retention(log: readonly ReviewLogEntry[], now: number, windowDays = 30): number | null {
  const recent = log.filter((l) => l.at >= now - windowDays * DAY && l.prevState === 2);
  if (recent.length === 0) return null;
  return recent.filter((l) => l.grade > 1).length / recent.length;
}

export interface Maturity {
  new: number;
  learning: number;
  young: number;
  mature: number;
}

export function maturity(states: readonly (ReviewState | undefined)[]): Maturity {
  const out: Maturity = { new: 0, learning: 0, young: 0, mature: 0 };
  for (const s of states) {
    if (!s || s.reps === 0) out.new++;
    else if (s.state === 1 || s.state === 3) out.learning++;
    else if (s.scheduledDays >= 21) out.mature++;
    else out.young++;
  }
  return out;
}

/** Cards coming due on each of the next `days` days (index 0 = today, includes overdue). */
export function forecast(states: readonly ReviewState[], now: number, days = 7, tz?: number): number[] {
  const today = dayIndex(now, tz);
  const out = new Array<number>(days).fill(0);
  for (const s of states) {
    if (s.reps === 0) continue;
    const idx = Math.max(0, dayIndex(s.dueAt, tz) - today);
    if (idx < days) out[idx] = (out[idx] ?? 0) + 1;
  }
  return out;
}
