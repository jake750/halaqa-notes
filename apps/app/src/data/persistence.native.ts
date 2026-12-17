import * as SQLite from 'expo-sqlite';
import * as Y from 'yjs';
import type { DocStore } from './doc-store';

/**
 * Native: one SQLite table of Yjs updates per device. Every local or remote change
 * is appended as it happens (so nothing is lost if the app is killed), and on open
 * the rows are merged into a single compacted row once they pile up.
 */
const ORIGIN = 'sqlite';
const COMPACT_AFTER = 64;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
function db() {
  dbPromise ??= SQLite.openDatabaseAsync('halaqa.db').then(async (d) => {
    await d.execAsync(
      'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL, data BLOB NOT NULL); CREATE INDEX IF NOT EXISTS updates_doc ON updates (doc);',
    );
    return d;
  });
  return dbPromise;
}

export function openDocStore(name: string, doc: Y.Doc): DocStore {
  let destroyed = false;
  const queue: Uint8Array[] = [];
  let flushing: Promise<void> | null = null;

  const flush = async () => {
    const d = await db();
    while (queue.length > 0) {
      const batch = queue.splice(0);
      const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
      await d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, merged);
    }
    flushing = null;
  };

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === ORIGIN || destroyed) return;
    queue.push(update);
    flushing ??= flush().catch((e) => {
      flushing = null;
      console.warn('[halaqa] failed to save update', e);
    });
  };

  const whenLoaded = (async () => {
    const d = await db();
    const rows = await d.getAllAsync<{ id: number; data: Uint8Array }>('SELECT id, data FROM updates WHERE doc = ? ORDER BY id', name);
    if (rows.length > 0) {
      const merged = Y.mergeUpdates(rows.map((r) => new Uint8Array(r.data)));
      Y.applyUpdate(doc, merged, ORIGIN);
      if (rows.length > COMPACT_AFTER) {
        const lastId = rows[rows.length - 1]!.id;
        await d.withTransactionAsync(async () => {
          await d.runAsync('DELETE FROM updates WHERE doc = ? AND id <= ?', name, lastId);
          await d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, merged);
        });
      }
    }
    doc.on('update', onUpdate);
  })();

  return {
    whenLoaded,
    destroy: () => {
      destroyed = true;
      doc.off('update', onUpdate);
    },
    clear: async () => {
      const d = await db();
      await d.runAsync('DELETE FROM updates WHERE doc = ?', name);
    },
  };
}
