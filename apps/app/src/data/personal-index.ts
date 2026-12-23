import type * as Y from 'yjs';
import { getSettings, reviewLog, reviewsMap, type ReviewLogEntry, type ReviewState, type StudySettings } from '@halaqa/core';

export interface ReviewData {
  reviews: Record<string, ReviewState>;
  log: ReviewLogEntry[];
  settings: StudySettings;
}

/**
 * Cached view of the review data in the personal doc. Grading one card touches one entry
 * of `reviews` and appends to `log`, so only those are refreshed: copying the whole history
 * (and comparing it deeply with the previous copy) for every screen that shows a count made
 * each grade slower as the history grew. The object keeps its identity until something in
 * it changes, which makes it a safe snapshot for useSyncExternalStore.
 */
export class PersonalIndex {
  private data: ReviewData | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly doc: Y.Doc) {
    doc.on('afterTransaction', this.onTransaction);
  }

  private onTransaction = (tr: Y.Transaction) => {
    const reviews = tr.changed.get(reviewsMap(this.doc) as never);
    const log = tr.changed.has(reviewLog(this.doc) as never);
    const settings = tr.changed.has(this.doc.getMap('settings') as never);
    if (!reviews && !log && !settings) return;
    if (this.data) {
      const next = { ...this.data };
      if (reviews) {
        next.reviews = { ...next.reviews };
        for (const key of reviews) {
          if (key === null) continue;
          const state = reviewsMap(this.doc).get(key);
          if (state) next.reviews[key] = state;
          else delete next.reviews[key];
        }
      }
      if (log) next.log = reviewLog(this.doc).toArray();
      if (settings) next.settings = getSettings(this.doc);
      this.data = next;
    }
    this.listeners.forEach((fn) => fn());
  };

  read = (): ReviewData => {
    this.data ??= {
      reviews: Object.fromEntries(reviewsMap(this.doc).entries()),
      log: reviewLog(this.doc).toArray(),
      settings: getSettings(this.doc),
    };
    return this.data;
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
}
