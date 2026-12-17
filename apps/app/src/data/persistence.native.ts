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
  /** Rows written for this doc since it was last compacted. */
  let rows = 0;

  const compact = async (d: SQLite.SQLiteDatabase) => {
    const full = Y.encodeStateAsUpdate(doc);
    await d.withTransactionAsync(async () => {
      await d.runAsync('DELETE FROM updates WHERE doc = ?', name);
      await d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, full);
    });
    rows = 1;
  };

  const flush = async () => {
    const d = await db();
    while (queue.length > 0) {
      const batch = queue.splice(0);
      const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
      await d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, merged);
      rows++;
    }
    // Compact while the app runs too, not only at startup, so long sessions stay small.
    if (rows > COMPACT_AFTER && !destroyed) await compact(d);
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
    const stored = await d.getAllAsync<{ id: number; data: Uint8Array }>('SELECT id, data FROM updates WHERE doc = ? ORDER BY id', name);
    rows = stored.length;
    if (stored.length > 0) Y.applyUpdate(doc, Y.mergeUpdates(stored.map((r) => new Uint8Array(r.data))), ORIGIN);
    doc.on('update', onUpdate);
    if (rows > COMPACT_AFTER) await compact(d);
  })();

  const destroy = () => {
    destroyed = true;
    doc.off('update', onUpdate);
  };

  return {
    whenLoaded,
    destroy,
    clear: async () => {
      // Stop writing first and let an in-flight flush finish, so it can't re-insert rows after the delete.
      destroy();
      await flushing?.catch(() => {});
      const d = await db();
      await d.runAsync('DELETE FROM updates WHERE doc = ?', name);
    },
  };
}
