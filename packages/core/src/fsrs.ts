import {
  type StepUnit,
  dateChrono,
  defineScheduler,
  Rating,
  schedulerDesiredRetentionMiddleware,
  schedulerFuzzingMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
} from 'ts-fsrs';
import { FSRS7Model, migrateFSRS7Parameters } from 'ts-fsrs/models/fsrs-7';

/**
 * FSRS-7 scheduling, built synchronously (DefaultScheduler() lazy-loads the model
 * with a dynamic import, which we avoid so Hermes and the web build behave the same).
 * Learning steps are honoured (allowModelOverride off) so a fresh card answered
 * "Again" comes back in a minute, the way Anki users expect.
 */

export type Grade = 1 | 2 | 3 | 4;
export const GRADES: readonly Grade[] = [1, 2, 3, 4];
export const GRADE_LABEL: Record<Grade, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

/** Review state as stored in Yjs: only JSON-safe values, dates as epoch ms. */
export interface ReviewState {
  stability: number;
  stabilityFast: number;
  difficulty: number;
  state: number;
  scheduleStatus: string;
  dueAt: number;
  lastReviewAt: number | null;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
}

export interface ReviewLogEntry {
  cardKey: string;
  grade: Grade;
  at: number;
  /** state before the review: 0 new, 1 learning, 2 review, 3 relearning */
  prevState: number;
  scheduledDays: number;
}

export interface SchedulerOptions {
  desiredRetention?: number;
  fuzz?: boolean;
  learningSteps?: StepUnit[];
  relearningSteps?: StepUnit[];
}

const LEARNING_STEPS: StepUnit[] = ['1m', '10m'];
const RELEARNING_STEPS: StepUnit[] = ['10m'];

function build(opts: SchedulerOptions = {}) {
  const learningSteps = opts.learningSteps ?? LEARNING_STEPS;
  const relearningSteps = opts.relearningSteps ?? RELEARNING_STEPS;
  return defineScheduler({ model: FSRS7Model, chrono: dateChrono })
    .use(
      schedulerDesiredRetentionMiddleware,
      schedulerFuzzingMiddleware,
      schedulerStatsMiddleware,
      schedulerScheduledDaysMiddleware,
      schedulerLearningStepsMiddleware,
      schedulerMaximumIntervalMiddleware,
      schedulerMonotonicIntervalMiddleware,
    )
    .create({
      config: {
        fractionalDays: true,
        weights: migrateFSRS7Parameters(),
        enableShortTerm: true,
        desiredRetention: opts.desiredRetention ?? 0.9,
        learningSteps,
        relearningSteps,
        allowModelOverride: false,
        enableFuzz: opts.fuzz ?? false,
        maximumInterval: 36_500,
      },
    });
}

type Scheduler = ReturnType<typeof build>;
type SchedulerCard = ReturnType<Scheduler['newCard']>;

const toMs = (value: unknown): number | null => (value instanceof Date ? value.getTime() : value == null ? null : Number(value));

function serialize(card: SchedulerCard): ReviewState {
  const c = card as unknown as Record<string, unknown>;
  return {
    stability: Number(c.stability ?? 0),
    stabilityFast: Number(c.stabilityFast ?? 0),
    difficulty: Number(c.difficulty ?? 0),
    state: Number(c.state ?? 0),
    scheduleStatus: String(c.scheduleStatus ?? 'new'),
    dueAt: toMs(c.dueAt) ?? 0,
    lastReviewAt: toMs(c.lastReviewAt),
    reps: Number(c.reps ?? 0),
    lapses: Number(c.lapses ?? 0),
    scheduledDays: Number(c.scheduledDays ?? 0),
    learningStep: Number(c.learningStep ?? 0),
  };
}

function deserialize(state: ReviewState, cardId: string): SchedulerCard {
  return {
    ...state,
    cardId,
    dueAt: new Date(state.dueAt),
    lastReviewAt: state.lastReviewAt == null ? null : new Date(state.lastReviewAt),
  } as unknown as SchedulerCard;
}

export function createScheduler(opts: SchedulerOptions = {}) {
  const scheduler = build(opts);
  return {
    newState(now: number): ReviewState {
      return serialize(scheduler.newCard({ now: new Date(now) }));
    },
    grade(state: ReviewState, grade: Grade, now: number, cardKey = 'card'): { state: ReviewState; log: ReviewLogEntry } {
      const result = scheduler.review({ card: deserialize(state, cardKey), grade: grade as unknown as (typeof Rating)["Good"], now: new Date(now) });
      const next = serialize(result.card as SchedulerCard);
      return {
        state: next,
        log: { cardKey, grade, at: now, prevState: state.state, scheduledDays: next.scheduledDays },
      };
    },
    /**
     * What each button would do, computed once with one clock. The session shows these
     * intervals and then records the chosen one as is, so the label under a button is
     * always the interval you get (fuzz included).
     */
    outcomes(state: ReviewState, now: number, cardKey = 'card'): Record<Grade, { state: ReviewState; log: ReviewLogEntry }> {
      return { 1: this.grade(state, 1, now, cardKey), 2: this.grade(state, 2, now, cardKey), 3: this.grade(state, 3, now, cardKey), 4: this.grade(state, 4, now, cardKey) };
    },
    /** Due time for each button, so the UI can show "1m · 10m · 3d · 8d" before answering. */
    preview(state: ReviewState, now: number): Record<Grade, number> {
      const out = { 1: now, 2: now, 3: now, 4: now } as Record<Grade, number>;
      for (const item of scheduler.preview({ card: deserialize(state, 'preview'), now: new Date(now) })) {
        const grade = Number(item.grade) as Grade;
        out[grade] = toMs((item.card as unknown as { dueAt: Date }).dueAt) ?? now;
      }
      return out;
    },
    /** Probability (0..1) the card is still remembered at `now`. */
    retrievability(state: ReviewState, now: number): number {
      if (state.lastReviewAt == null || state.stability <= 0) return 0;
      const elapsedDays = Math.max(0, (now - state.lastReviewAt) / 86_400_000);
      type Memory = Parameters<Scheduler['model']['forgettingCurve']>[0];
      const memory: Memory = { stability: state.stability, stabilityFast: state.stabilityFast, difficulty: state.difficulty };
      return scheduler.model.forgettingCurve(memory, elapsedDays);
    },
  };
}

export type HalaqaScheduler = ReturnType<typeof createScheduler>;

export const isDue = (state: ReviewState | undefined, now: number): boolean => !state || state.dueAt <= now;
export const isNew = (state: ReviewState | undefined): boolean => !state || state.reps === 0;

export type IntervalUnit = 'now' | 'm' | 'h' | 'd' | 'mo' | 'y';

/**
 * A waiting time as one rounded number and its unit, so each language can word it.
 * The unit is picked after rounding: 59.7 minutes is "1h", never "60m".
 */
export function intervalParts(ms: number): { value: number; unit: IntervalUnit } {
  const minutes = ms / 60_000;
  if (!(minutes >= 1)) return { value: 0, unit: 'now' };
  if (Math.round(minutes) < 60) return { value: Math.round(minutes), unit: 'm' };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { value: hours, unit: 'h' };
  const days = minutes / 1440;
  if (Math.round(days) < 30) return { value: Math.round(days), unit: 'd' };
  const months = days / 30.44;
  const shown = Number(months.toFixed(months < 9.95 ? 1 : 0));
  if (shown < 12) return { value: Math.max(1, shown), unit: 'mo' };
  return { value: Math.max(1, Number((days / 365.25).toFixed(1))), unit: 'y' };
}

/** "now", "1m", "10m", "4h", "3d", "2.5mo", "1.2y" */
export function formatInterval(ms: number): string {
  const { value, unit } = intervalParts(ms);
  return unit === 'now' ? 'now' : `${value}${unit}`;
}
