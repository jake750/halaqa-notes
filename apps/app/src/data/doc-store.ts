import type * as Y from 'yjs';

/** Local, durable storage for one Y.Doc. Platform files implement it. */
export interface DocStore {
  /** Resolves once everything stored on this device has been applied to the doc. */
  whenLoaded: Promise<void>;
  destroy(): void;
  /** Wipe this doc from the device (used when leaving a group). */
  clear(): Promise<void>;
}

export type OpenDocStore = (name: string, doc: Y.Doc) => DocStore;
