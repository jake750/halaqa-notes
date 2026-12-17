import { IndexeddbPersistence } from 'y-indexeddb';
import type * as Y from 'yjs';
import { PROFILE } from '../lib/config';
import type { DocStore } from './doc-store';

/** Web: y-indexeddb (append-only updates with automatic compaction). */
export function openDocStore(name: string, doc: Y.Doc): DocStore {
  const idb = new IndexeddbPersistence(`halaqa:${PROFILE}:${name}`, doc);
  return {
    whenLoaded: idb.whenSynced.then(() => undefined),
    destroy: () => void idb.destroy(),
    clear: () => idb.clearData(),
  };
}
