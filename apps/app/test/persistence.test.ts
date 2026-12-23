// @ts-expect-error Node's own module: the app's types leave Node out on purpose.
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

/** expo-sqlite on top of Node's own SQLite: real SQL, plus switches to make it fail. */
const fake = vi.hoisted(() => ({ db: null as unknown as InstanceType<typeof DatabaseSync>, failOpen: 0, failInserts: 0, inTransaction: false, overlap: false }));
const pause = () => new Promise((r) => setTimeout(r, 1));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => {
    if (fake.failOpen-- > 0) throw new Error('disk is full');
    const run = async (sql: string, ...args: unknown[]) => {
      const inside = fake.inTransaction;
      await pause();
      if (sql.startsWith('INSERT INTO updates') && fake.failInserts > 0) {
        fake.failInserts--;
        throw new Error('disk is full');
      }
      if (fake.inTransaction !== inside) fake.overlap = true;
      fake.db.prepare(sql).run(...(args as never[]));
    };
    return {
      execAsync: async (sql: string) => fake.db.exec(sql),
      runAsync: run,
      getAllAsync: async (sql: string, ...args: unknown[]) => fake.db.prepare(sql).all(...(args as never[])),
      getFirstAsync: async (sql: string, ...args: unknown[]) => fake.db.prepare(sql).get(...(args as never[])) ?? null,
      withTransactionAsync: async (task: () => Promise<void>) => {
        if (fake.inTransaction) fake.overlap = true;
        fake.inTransaction = true;
        fake.db.exec('BEGIN');
        try {
          await task();
          fake.db.exec('COMMIT');
        } catch (e) {
          fake.db.exec('ROLLBACK');
          throw e;
        } finally {
          fake.inTransaction = false;
        }
      },
    };
  },
}));

async function load() {
  vi.resetModules();
  return (await import('../src/data/persistence.native')).openDocStore;
}
const rows = (doc: string) => (fake.db.prepare('SELECT COUNT(*) AS n FROM updates WHERE doc = ?').get(doc) as { n: number }).n;
const text = (doc: Y.Doc) => doc.getText('t').toString();

beforeEach(() => {
  Object.assign(fake, { db: new DatabaseSync(':memory:'), failOpen: 0, failInserts: 0, inTransaction: false, overlap: false });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('Android storage', () => {
  it('keeps an update whose write failed and writes it on the next try', async () => {
    const open = await load();
    const doc = new Y.Doc();
    await open('a', doc).whenLoaded;
    fake.failInserts = 1;
    doc.getText('t').insert(0, 'kept');
    await vi.waitFor(() => expect(rows('a')).toBe(1), { timeout: 5_000 });
    const again = new Y.Doc();
    await (await load())('a', again).whenLoaded;
    expect(text(again)).toBe('kept');
  });

  it('can be opened again after opening the database failed', async () => {
    const open = await load();
    fake.failOpen = 1;
    await expect(open('a', new Y.Doc()).whenLoaded).rejects.toThrow('disk is full');
    await expect(open('a', new Y.Doc()).whenLoaded).resolves.toBeUndefined();
  });

  it('never lets one doc write inside the transaction of another', async () => {
    const open = await load();
    const [a, b] = [new Y.Doc(), new Y.Doc()];
    await Promise.all([open('a', a).whenLoaded, open('b', b).whenLoaded]);
    for (let i = 0; i < 90; i++) {
      a.getText('t').insert(0, 'x');
      b.getText('t').insert(0, 'y');
      await pause();
    }
    await vi.waitFor(() => expect(rows('a') + rows('b')).toBeGreaterThan(1));
    await new Promise((r) => setTimeout(r, 300));
    expect(fake.overlap).toBe(false);
    const [a2, b2] = [new Y.Doc(), new Y.Doc()];
    const reopened = await load();
    await Promise.all([reopened('a', a2).whenLoaded, reopened('b', b2).whenLoaded]);
    expect([text(a2).length, text(b2).length]).toEqual([90, 90]);
  });

  it('remembers small facts, and clear() removes them with the doc', async () => {
    const open = await load();
    const doc = new Y.Doc();
    const store = open('a', doc);
    await store.whenLoaded;
    doc.getText('t').insert(0, 'secret');
    await store.set('unsynced', '1');
    expect(await store.get('unsynced')).toBe('1');
    expect(await store.get('nothing')).toBeNull();
    await store.clear();
    expect(rows('a')).toBe(0);
    expect(await open('a', new Y.Doc()).get('unsynced')).toBeNull();
  });
});
