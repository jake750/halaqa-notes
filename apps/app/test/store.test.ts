import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { addCard, createNote, initGroup, listMembers, listVersions, noteFragment, setNoteTrashed, toBase64, upsertMember } from '@halaqa/core';

// Nothing listens on this port: the session stays offline unless a test fakes the server.
process.env.EXPO_PUBLIC_SYNC_HOST = '127.0.0.1:9';
/** What each store holds "on disk", so a test can close and reopen the app. */
const disk = vi.hoisted(() => ({ facts: new Map<string, string>(), docs: new Map<string, Uint8Array>(), broken: new Set<string>(), cleared: [] as string[] }));
vi.mock('../src/data/persistence', () => ({
  keepStorage() {},
  openDocStore: (name: string, doc: Y.Doc) => {
    const saved = disk.docs.get(name);
    if (saved) Y.applyUpdate(doc, saved, 'sqlite');
    doc.on('update', () => disk.docs.set(name, Y.encodeStateAsUpdate(doc)));
    return {
      whenLoaded: disk.broken.has(name) ? Promise.reject(new Error('broken')) : Promise.resolve(),
      get: async (key: string) => disk.facts.get(`${name}/${key}`) ?? null,
      set: async (key: string, value: string) => void disk.facts.set(`${name}/${key}`, value),
      destroy() {},
      clear: async () => {
        disk.cleared.push(name);
        disk.docs.delete(name);
      },
    };
  },
}));

const { AppStore, GroupSession, cleanPresenceUser } = await import('../src/data/store');
const { STRINGS } = await import('../src/lib/strings');
type App = ConstructorParameters<typeof GroupSession>[1];

const fakeApp = { profile: { id: 'me', name: 'Me', color: '#1F6B55', createdAt: 0 }, strings: STRINGS.en, renameRef() {} } as unknown as App;
const sessions: InstanceType<typeof GroupSession>[] = [];
function session() {
  const s = new GroupSession({ id: 'aaaaaaaaaaaaaaaaaaaa', secret: 's'.repeat(24), name: 'G', joinedAt: 0 }, fakeApp);
  sessions.push(s);
  return s;
}
afterEach(() => {
  sessions.splice(0).forEach((s) => s.destroy());
  disk.facts.clear();
  disk.docs.clear();
  disk.broken.clear();
  disk.cleared.length = 0;
  vi.useRealTimers();
});

/** Pretend the server accepted the connection and answered. Returns what the app sent. */
function online(s: InstanceType<typeof GroupSession>): string[] {
  const sent: string[] = [];
  const provider = s.provider!;
  Object.defineProperty(provider, 'wsconnected', { value: true, configurable: true });
  provider.sendMessage = (m: string) => void sent.push(m);
  provider.emit('sync', [true]);
  return sent;
}

function para(text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

describe('presence from other devices is cleaned before it reaches the UI', () => {
  it('keeps only a hex colour and a short name', () => {
    expect(cleanPresenceUser({ id: 'u1', name: 'Amal', color: '#12abEF' })).toEqual({ id: 'u1', name: 'Amal', color: '#12abEF' });
    expect(cleanPresenceUser({ id: 'u1', name: 'x'.repeat(200), color: 'red; background:url(//evil)' })).toEqual({
      id: 'u1',
      name: 'x'.repeat(40),
      color: '#6B7280',
    });
    expect(cleanPresenceUser({ id: 'u1', name: '  ', color: '#abc' })?.name).toBe('Guest');
    expect(cleanPresenceUser({ name: 'no id' })).toBeNull();
    expect(cleanPresenceUser('nope')).toBeNull();
  });
});

describe('sync status and offline safety', () => {
  it('marks edits as unsynced until the server state vector covers them', () => {
    const s = session();
    const changes = vi.fn();
    s.subscribeStatus(changes);
    const id = createNote(s.doc, { by: 'me' });
    expect(s.status.unsynced).toBe(true);
    expect(changes).toHaveBeenCalled();

    s.connect();
    const provider = s.provider!;
    provider.sendMessage = () => {};
    provider.emit('sync', [true]);
    expect(s.status.state).toBe('synced');

    // A server that is behind does not clear the flag...
    const behind = Y.encodeStateVector(new Y.Doc());
    provider.emit('custom-message', [`sv:${toBase64(behind)}`]);
    expect(s.status.unsynced).toBe(true);
    // ...one that has everything does.
    provider.emit('custom-message', [`sv:${toBase64(Y.encodeStateVector(s.doc))}`]);
    expect(s.status.unsynced).toBe(false);
    noteFragment(s.doc, id).insert(0, [para('more')]);
    expect(s.status.unsynced).toBe(true);
  });

  it('editor typing counts as a local edit', () => {
    const s = session();
    const id = createNote(s.doc, { by: 'me' });
    s.provider = null;
    const replica = new Y.Doc();
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(s.doc));
    const update = (() => {
      let out: Uint8Array | null = null;
      replica.on('update', (u: Uint8Array) => (out = u));
      noteFragment(replica, id).insert(0, [para('typed')]);
      return out!;
    })();
    s.connect();
    s.provider!.sendMessage = () => {};
    s.provider!.emit('sync', [true]);
    s.provider!.emit('custom-message', [`sv:${toBase64(Y.encodeStateVector(s.doc))}`]);
    expect(s.status.unsynced).toBe(false);
    Y.applyUpdate(s.doc, update, 'editor');
    expect(s.status.unsynced).toBe(true);
  });

  it('saves an "Offline edits" version of notes typed offline before reconnecting', () => {
    const s = session();
    const id = createNote(s.doc, { by: 'me' });
    noteFragment(s.doc, id).insert(0, [para('written on the bus')]);
    s.markEdited(id); // the editor reports typing while not synced
    s.connect();
    const provider = s.provider!;
    const sent: string[] = [];
    provider.sendMessage = (m: string) => void sent.push(m);
    provider.emit('status', [{ status: 'connected' }]);
    const versions = listVersions(s.doc, id);
    expect(versions[0]?.label).toBe('Offline edits');
    // The key goes in the first message, never in the URL.
    expect(sent).toEqual([`auth:${'s'.repeat(24)}`]);
    expect(provider.url).not.toContain('s'.repeat(24));
    // Only once.
    provider.emit('status', [{ status: 'connected' }]);
    expect(listVersions(s.doc, id)).toHaveLength(1);
  });
});

describe('what survives closing the app or losing the connection', () => {
  it('still knows about unsynced edits and offline notes after a restart', async () => {
    const first = session();
    const id = createNote(first.doc, { by: 'me' });
    noteFragment(first.doc, id).insert(0, [para('written on the bus')]);
    first.markEdited(id);

    const second = session();
    await second.start();
    expect(second.status.unsynced).toBe(true);
    second.provider!.sendMessage = () => {};
    second.provider!.emit('status', [{ status: 'connected' }]);
    expect(listVersions(second.doc, id)[0]?.label).toBe('Offline edits');
  });

  it('reconnects when a socket that looks open does not answer', () => {
    vi.useFakeTimers();
    const s = session();
    s.connect();
    const sent = online(s);
    const dead = s.provider;
    s.wake();
    expect(sent).toEqual(['sv']);
    vi.advanceTimersByTime(8_100);
    expect(s.provider).not.toBe(dead);
    expect(s.status.state).not.toBe('synced');

    // An answer in time keeps the connection.
    online(s);
    const alive = s.provider;
    s.wake();
    s.provider!.emit('custom-message', [`sv:${toBase64(Y.encodeStateVector(s.doc))}`]);
    vi.advanceTimersByTime(60_000);
    expect(s.provider).toBe(alive);
  });

  it('says why a backup could not be fetched, and answers every caller', async () => {
    const s = session();
    s.connect();
    await expect(s.listBackups()).rejects.toMatchObject({ code: 'offline' });
    online(s);
    const both = Promise.all([s.listBackups(), s.listBackups()]);
    s.provider!.emit('custom-message', ['backups:[{"at":5,"bytes":9}]']);
    expect(await both).toEqual([[{ at: 5, bytes: 9 }], [{ at: 5, bytes: 9 }]]);
    const gone = s.fetchBackup(5);
    s.provider!.emit('custom-message', ['backup:5:']);
    await expect(gone).rejects.toMatchObject({ code: 'gone' });
    const cut = s.fetchBackup(6);
    s.provider!.emit('connection-close', []);
    await expect(cut).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('presence', () => {
  it('shows a person with two tabs once, in the note they have open', () => {
    const s = session();
    const user = { id: 'lina', name: 'Lina', color: '#123456' };
    const states = s.awareness.getStates() as Map<number, unknown>;
    states.set(1, { user, noteId: null });
    states.set(2, { user, noteId: 'n1' });
    s.awareness.emit('change', [{ added: [1, 2], updated: [], removed: [] }, 'test']);
    expect(s.presence()).toMatchObject([{ user: { id: 'lina' }, noteId: 'n1' }]);
  });
});

describe('the store as a whole', () => {
  it('opens even when one group on the device is broken', async () => {
    const before = new AppStore();
    await before.ready;
    const good = await before.createGroup('Biology');
    const bad = await before.createGroup('Chemistry');
    before.sessions.forEach((s) => sessions.push(s));
    disk.broken.add(`group:${bad.id}`);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const after = new AppStore();
    await after.ready;
    expect(after.bootError).toBeNull();
    expect(after.sessionList.map((s) => s.id)).toEqual([good.id]);
    after.sessions.forEach((s) => sessions.push(s));
  });

  it('leaving takes me off the member list and wipes the group from this device', async () => {
    const store = new AppStore();
    await store.ready;
    const s = await store.createGroup('Biology');
    expect(listMembers(s.doc)).toHaveLength(1);
    await store.leaveGroup(s.id);
    expect(listMembers(s.doc)).toHaveLength(0);
    expect(disk.cleared).toEqual([`group:${s.id}`]);
    expect(store.sessionList).toHaveLength(0);
  });

  it('joining again right after leaving keeps what is written from then on', async () => {
    const store = new AppStore();
    await store.ready;
    const first = await store.createGroup('Biology');
    first.connect();
    online(first);
    createNote(first.doc, { by: 'me' });
    const leaving = store.leaveGroup(first.id);
    // Still waiting for the server to confirm the last edit when the invite is opened again.
    const joining = store.joinGroup(first.ref.secret, 'Biology');
    await new Promise((r) => setTimeout(r, 20));
    expect(disk.cleared).toEqual([]);
    first.provider!.emit('custom-message', [`sv:${toBase64(Y.encodeStateVector(first.doc))}`]);
    await leaving;
    const second = await joining;
    sessions.push(second);
    const id = createNote(second.doc, { by: 'me', title: 'After' });
    expect(disk.cleared).toEqual([`group:${first.id}`]);
    const stored = new Y.Doc();
    Y.applyUpdate(stored, disk.docs.get(`group:${first.id}`)!);
    expect([...stored.getMap('notes').keys()]).toEqual([id]);
    expect(store.sessionList).toEqual([second]);
  });

  it('closes a group left on another device, but keeps the local copy while it holds unsynced edits', async () => {
    const store = new AppStore();
    await store.ready;
    const s = await store.createGroup('Biology');
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(store.personal));
    other.getMap('groups').delete(s.id);
    Y.applyUpdate(store.personal, Y.encodeStateAsUpdate(other), 'remote');
    expect(store.sessionList).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(disk.cleared).toEqual([]);
    expect(disk.docs.has(`group:${s.id}`)).toBe(true);
  });

  it('grading refreshes the review view without rebuilding what did not change', async () => {
    const store = new AppStore();
    await store.ready;
    const index = store.personalIndex;
    const before = index.read();
    const seen = vi.fn();
    index.subscribe(seen);
    store.personal.getMap('profile').set('name', 'Sara');
    expect(seen).not.toHaveBeenCalled();
    expect(index.read()).toBe(before);
    store.personal.getMap('settings').set('newPerDay', 7);
    expect(index.read().settings.newPerDay).toBe(7);
    expect(index.read().reviews).toBe(before.reviews);
    expect(index.read().log).toBe(before.log);
  });
});

describe('cards of notes in the trash', () => {
  it('leave the queue until the note is restored', () => {
    const s = session();
    initGroup(s.doc, { name: 'G', by: 'me' });
    upsertMember(s.doc, { id: 'me', name: 'Me', color: '#123456' });
    const [a, b] = [createNote(s.doc, { by: 'me' }), createNote(s.doc, { by: 'me' })];
    addCard(s.doc, { noteId: a, front: 'qa', back: 'x', by: 'me' });
    addCard(s.doc, { noteId: b, front: 'qb', back: 'x', by: 'me' });
    const all = s.index.liveCards();
    expect(all).toHaveLength(2);
    noteFragment(s.doc, a).insert(0, [para('typing changes nothing here')]);
    expect(s.index.liveCards()).toBe(all);
    setNoteTrashed(s.doc, b, true);
    expect(s.index.liveCards().map((c) => c.front)).toEqual(['qa']);
    setNoteTrashed(s.doc, b, false);
    expect(s.index.liveCards()).toHaveLength(2);
  });
});
