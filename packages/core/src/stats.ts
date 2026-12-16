import type { ReviewLogEntry, ReviewState } from './fsrs';

const DAY = 86_400_000;

/** Local midnight for the day containing `t`, using the given UTC offset in minutes (Date#getTimezoneOffset). */
export function startOfDay(t: number, tzOffsetMinutes = new Date(t).getTimezoneOffset()): number {
  const local = t - tzOffsetMinutes * 60_000;
  return local - (((local % DAY) + DAY) % DAY) + tzOffsetMinutes * 60_000;
}

export interface DayCount {
  day: number;
  count: number;
}

export function reviewsPerDay(log: readonly ReviewLogEntry[], now: number, days: number, tz?: number): DayCount[] {
  const today = startOfDay(now, tz);
  const out: DayCount[] = [];
  for (let i = days - 1; i >= 0; i--) out.push({ day: today - i * DAY, count: 0 });
  const first = out[0]?.day ?? today;
  for (const entry of log) {
    if (entry.at < first) continue;
    const idx = Math.floor((startOfDay(entry.at, tz) - first) / DAY);
    const slot = out[idx];
    if (slot) slot.count++;
  }
  return out;
}

/** Consecutive days with at least one review, counting today only if it already has one. */
export function streak(log: readonly ReviewLogEntry[], now: number, tz?: number): number {
  const days = new Set(log.map((l) => startOfDay(l.at, tz)));
  let day = startOfDay(now, tz);
  if (!days.has(day)) day -= DAY;
  let count = 0;
  while (days.has(day)) {
    count++;
    day -= DAY;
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
  const today = startOfDay(now, tz);
  const out = new Array<number>(days).fill(0);
  for (const s of states) {
    if (s.reps === 0) continue;
    const idx = Math.max(0, Math.floor((startOfDay(s.dueAt, tz) - today) / DAY));
    if (idx < days) out[idx] = (out[idx] ?? 0) + 1;
  }
  return out;
}
