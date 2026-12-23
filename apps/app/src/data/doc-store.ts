import type * as Y from 'yjs';

/** Local, durable storage for one Y.Doc. Platform files implement it. */
export interface DocStore {
  /** Resolves once everything stored on this device has been applied to the doc. Rejects if storage can't be opened. */
  whenLoaded: Promise<void>;
  /** Small facts about the doc that belong to this device only and never sync. */
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** Stop storing. Everything written so far stays on the device. */
  destroy(): void;
  /** Wipe this doc from the device (used when leaving a group). */
  clear(): Promise<void>;
}

export type OpenDocStore = (name: string, doc: Y.Doc) => DocStore;
