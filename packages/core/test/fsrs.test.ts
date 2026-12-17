import { describe, expect, it } from 'vitest';
import { createScheduler, formatInterval, isDue, type Grade, type ReviewState } from '../src';

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1, 9);

describe('FSRS scheduling', () => {
  const s = createScheduler({ fuzz: false });

  it('new card: Again < Hard < Good < Easy, with learning steps for Again/Good', () => {
    const fresh = s.newState(T0);
    expect(isDue(fresh, T0)).toBe(true);
    const p = s.preview(fresh, T0);
    expect(p[1] - T0).toBe(1 * MIN);
    expect(p[3] - T0).toBe(10 * MIN);
    expect(p[1]).toBeLessThan(p[2]);
    expect(p[2]).toBeLessThan(p[3]);
    expect(p[4] - T0).toBeGreaterThanOrEqual(DAY);
  });

  it('preview matches what grading actually schedules', () => {
    const fresh = s.newState(T0);
    const p = s.preview(fresh, T0);
    for (const g of [1, 2, 3, 4] as Grade[]) expect(s.grade(fresh, g, T0).state.dueAt).toBe(p[g]);
  });

  it('successful reviews grow the interval; a lapse shrinks it and counts', () => {
    let state: ReviewState = s.newState(T0);
    let now = T0;
    const intervals: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = s.grade(state, 3, now, 'k');
      intervals.push(r.state.dueAt - now);
      now = r.state.dueAt;
      state = r.state;
    }
    // After graduating, each Good review pushes the next one further out.
    const review = intervals.slice(2);
    for (let i = 1; i < review.length; i++) expect(review[i]!).toBeGreaterThan(review[i - 1]!);
    expect(state.reps).toBe(6);
    const before = intervals[intervals.length - 1]!;
    const lapse = s.grade(state, 1, now, 'k');
    expect(lapse.state.lapses).toBe(1);
    expect(lapse.state.dueAt - now).toBeLessThan(before);
    expect(lapse.state.dueAt - now).toBeLessThanOrEqual(10 * MIN);
    expect(lapse.log).toMatchObject({ cardKey: 'k', grade: 1, prevState: 2 });
  });

  it('higher retention target means shorter intervals', () => {
    const strict = createScheduler({ desiredRetention: 0.97 });
    const relaxed = createScheduler({ desiredRetention: 0.8 });
    const grow = (sched: typeof s) => {
      let st = sched.newState(T0);
      let now = T0;
      for (let i = 0; i < 4; i++) {
        st = sched.grade(st, 3, now).state;
        now = st.dueAt;
      }
      return st.scheduledDays;
    };
    expect(grow(strict)).toBeLessThan(grow(relaxed));
  });

  it('state is plain JSON (safe to store in Yjs) and round-trips', () => {
    const r = s.grade(s.newState(T0), 3, T0);
    const copy = JSON.parse(JSON.stringify(r.state)) as ReviewState;
    expect(s.grade(copy, 3, r.state.dueAt).state).toEqual(s.grade(r.state, 3, r.state.dueAt).state);
    expect(typeof r.state.dueAt).toBe('number');
  });

  it('retrievability decays with time', () => {
    let st = s.newState(T0);
    st = s.grade(st, 3, T0).state;
    st = s.grade(st, 3, st.dueAt).state;
    const at = st.lastReviewAt!;
    expect(s.retrievability(st, at + DAY)).toBeGreaterThan(s.retrievability(st, at + 30 * DAY));
  });

  it('formats intervals for buttons', () => {
    expect(formatInterval(30_000)).toBe('now');
    expect(formatInterval(10 * MIN)).toBe('10m');
    expect(formatInterval(5 * 3_600_000)).toBe('5h');
    expect(formatInterval(3 * DAY)).toBe('3d');
    expect(formatInterval(75 * DAY)).toBe('2.5mo');
    expect(formatInterval(800 * DAY)).toBe('2.2y');
  });
});

describe('interval labels match what gets scheduled', () => {
  it('records exactly the outcome shown under the button, fuzz included', async () => {
    const { createScheduler } = await import('../src');
    const s = createScheduler({ fuzz: true });
    let now = Date.UTC(2026, 0, 1);
    let state = s.newState(now);
    // Graduate the card so intervals are long enough for fuzz to apply.
    for (let i = 0; i < 4; i++) {
      state = s.grade(state, 3, now, 'k').state;
      now = state.dueAt;
    }
    const shown = s.outcomes(state, now, 'k');
    const again = s.outcomes(state, now, 'k');
    for (const g of [1, 2, 3, 4] as const) expect(again[g].state.dueAt).toBe(shown[g].state.dueAt);
    expect(shown[4].state.dueAt).toBeGreaterThan(shown[3].state.dueAt);
  });
});
