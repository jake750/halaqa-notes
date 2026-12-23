import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dayIndex, forecast, reviewsPerDay, startOfDay, streak, type ReviewLogEntry, type ReviewState } from '../src';

// Paris moved its clocks forward on 29 March 2026 and back on 25 October 2026.
const zone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const at = (iso: string) => new Date(iso).getTime();
const review = (iso: string): ReviewLogEntry => ({ cardKey: 'k', grade: 3, at: at(iso), prevState: 2, scheduledDays: 1 });
const due = (iso: string) => ({ reps: 1, dueAt: at(iso) }) as ReviewState;

describe('days around a clock change', () => {
  it('runs in the zone the cases are written for', () => {
    expect(new Date(at('2026-03-28T12:00:00Z')).getTimezoneOffset()).toBe(-60);
    expect(new Date(at('2026-03-30T12:00:00Z')).getTimezoneOffset()).toBe(-120);
  });

  it('a streak survives the short day in spring and the long day in autumn', () => {
    const spring = ['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31'].map((d) => review(`${d}T18:00:00`));
    expect(streak(spring, at('2026-03-31T20:00:00'))).toBe(5);
    const autumn = ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27'].map((d) => review(`${d}T00:10:00`));
    expect(streak(autumn, at('2026-10-27T09:00:00'))).toBe(5);
  });

  it('puts each review on its own day', () => {
    const log = [review('2026-03-28T23:30:00'), review('2026-03-29T00:30:00'), review('2026-03-29T23:30:00'), review('2026-03-30T00:30:00')];
    const days = reviewsPerDay(log, at('2026-03-30T10:00:00'), 4);
    expect(days.map((d) => d.count)).toEqual([0, 1, 2, 1]);
    expect(days.map((d) => new Date(d.day).getHours())).toEqual([0, 0, 0, 0]);
  });

  it('forecasts the right day after the change', () => {
    const states = [due('2026-03-29T00:30:00'), due('2026-03-30T00:30:00'), due('2026-03-31T23:30:00')];
    expect(forecast(states, at('2026-03-28T22:00:00'), 4)).toEqual([0, 1, 1, 1]);
  });

  it('local midnight is right on the day the clocks change', () => {
    const midnight = at('2026-03-29T00:00:00');
    expect(startOfDay(at('2026-03-29T15:00:00'))).toBe(midnight);
    expect(dayIndex(at('2026-03-30T00:00:00')) - dayIndex(midnight)).toBe(1);
  });
});
