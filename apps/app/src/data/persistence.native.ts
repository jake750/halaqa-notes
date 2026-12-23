import * as SQLite from 'expo-sqlite';
import * as Y from 'yjs';
import type { DocStore } from './doc-store';

/**
 * Native: one SQLite table of Yjs updates per device. Every local or remote change
 * is appended as it happens (so nothing is lost if the app is killed), and the rows
 * are merged into a single compacted row once they pile up.
 */
const ORIGIN = 'sqlite';
const COMPACT_AFTER = 64;
const RETRY_MS = 2_000;

type Database = SQLite.SQLiteDatabase;

let dbPromise: Promise<Database> | null = null;
function open(): Promise<Database> {
  dbPromise ??= SQLite.openDatabaseAsync('halaqa.db')
    .then(async (d) => {
      await d.execAsync(
        'PRAGMA journal_mode = WAL; ' +
          'CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL, data BLOB NOT NULL); ' +
          'CREATE INDEX IF NOT EXISTS updates_doc ON updates (doc); ' +
          'CREATE TABLE IF NOT EXISTS facts (doc TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (doc, key));',
      );
      return d;
    })
    .catch((e: unknown) => {
      // Don't keep a failed open: the next attempt (a retry, a tap on "Reload") must start afresh.
      dbPromise = null;
      throw e;
    });
  return dbPromise;
}

/**
 * All docs share one connection, and an expo-sqlite transaction is not exclusive: a write
 * from another doc could land inside it and be rolled back with it. One job at a time.
 */
let tail: Promise<unknown> = Promise.resolve();
function exclusive<T>(job: (d: Database) => Promise<T>): Promise<T> {
  const run = tail.then(async () => job(await open()));
  tail = run.catch(() => {});
  return run;
}

export function openDocStore(name: string, doc: Y.Doc): DocStore {
  let destroyed = false;
  let cleared = false;
  const queue: Uint8Array[] = [];
  let flushing: Promise<void> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  /** Rows written for this doc since it was last compacted. */
  let rows = 0;

  const compact = () =>
    exclusive(async (d) => {
      if (cleared) return;
      const full = Y.encodeStateAsUpdate(doc);
      await d.withTransactionAsync(async () => {
        await d.runAsync('DELETE FROM updates WHERE doc = ?', name);
        await d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, full);
      });
      rows = 1;
    }).catch((e: unknown) => console.warn('[halaqa] failed to compact', e));

  const flush = async () => {
    while (queue.length > 0 && !cleared) {
      const count = queue.length;
      const merged = count === 1 ? queue[0]! : Y.mergeUpdates(queue.slice(0, count));
      await exclusive((d) => d.runAsync('INSERT INTO updates (doc, data) VALUES (?, ?)', name, merged));
      // Only now: a failed write keeps its updates for the next try.
      queue.splice(0, count);
      rows++;
    }
    // Compact while the app runs too, not only at startup, so long sessions stay small.
    if (rows > COMPACT_AFTER && !destroyed) await compact();
  };

  const save = () => {
    if (flushing || retry) return;
    flushing = flush()
      .catch((e: unknown) => {
        console.warn('[halaqa] failed to save, trying again', e);
        retry = setTimeout(() => {
          retry = null;
          save();
        }, RETRY_MS);
      })
      .finally(() => {
        flushing = null;
        if (queue.length > 0 && !cleared) save();
      });
  };

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === ORIGIN || destroyed) return;
    queue.push(update);
    save();
  };

  const whenLoaded = (async () => {
    const stored = await exclusive((d) => d.getAllAsync<{ data: Uint8Array }>('SELECT data FROM updates WHERE doc = ? ORDER BY id', name));
    rows = stored.length;
    if (stored.length > 0) Y.applyUpdate(doc, Y.mergeUpdates(stored.map((r) => new Uint8Array(r.data))), ORIGIN);
    if (destroyed) return;
    doc.on('update', onUpdate);
    // Behind the first screen, not before it.
    if (rows > COMPACT_AFTER) void compact();
  })();

  const destroy = () => {
    destroyed = true;
    doc.off('update', onUpdate);
  };

  return {
    whenLoaded,
    get: async (key) => {
      const row = await exclusive((d) => d.getFirstAsync<{ value: string }>('SELECT value FROM facts WHERE doc = ? AND key = ?', name, key));
      return row?.value ?? null;
    },
    set: async (key, value) => {
      await exclusive(async (d) => {
        if (!cleared) await d.runAsync('INSERT OR REPLACE INTO facts (doc, key, value) VALUES (?, ?, ?)', name, key, value);
      });
    },
    destroy,
    clear: async () => {
      // Stop writing first and let an in-flight flush finish, so it can't re-insert rows after the delete.
      destroy();
      cleared = true;
      if (retry) clearTimeout(retry);
      await flushing;
      await exclusive(async (d) => {
        await d.runAsync('DELETE FROM updates WHERE doc = ?', name);
        await d.runAsync('DELETE FROM facts WHERE doc = ?', name);
      });
    },
  };
}

/** Android keeps app data until the app is uninstalled; only browsers evict it. */
export function keepStorage(): void {}
