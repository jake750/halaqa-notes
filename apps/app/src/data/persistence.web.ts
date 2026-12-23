import { IndexeddbPersistence } from 'y-indexeddb';
import type * as Y from 'yjs';
import { PROFILE } from '../lib/config';
import type { DocStore } from './doc-store';

/** Web: y-indexeddb (append-only updates with automatic compaction). */
export function openDocStore(name: string, doc: Y.Doc): DocStore {
  const idb = new IndexeddbPersistence(`halaqa:${PROFILE}:${name}`, doc);
  // `whenSynced` never settles when the database can't be opened (blocked storage, full disk);
  // the promise y-indexeddb opens it with is the one that rejects.
  const opened = (idb as unknown as { _db: Promise<unknown> })._db;
  return {
    whenLoaded: opened.then(() => idb.whenSynced).then(() => undefined),
    get: async (key) => {
      const value: unknown = await idb.get(key);
      return typeof value === 'string' ? value : null;
    },
    set: async (key, value) => {
      await idb.set(key, value);
    },
    destroy: () => void idb.destroy().catch(() => {}),
    clear: () => idb.clearData(),
  };
}

/** Ask the browser not to evict this site's data when the disk fills up. Chrome and Safari decide silently. */
export function keepStorage(): void {
  if (typeof navigator !== 'undefined') void navigator.storage?.persist?.().catch(() => {});
}
