import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createNote, listVersions, noteFragment, toBase64 } from '@halaqa/core';

// Nothing listens on this port: the session stays offline unless a test fakes the server.
process.env.EXPO_PUBLIC_SYNC_HOST = '127.0.0.1:9';
vi.mock('../src/data/persistence', () => ({
  openDocStore: () => ({ whenLoaded: Promise.resolve(), destroy() {}, clear: async () => {} }),
}));

const { GroupSession, cleanPresenceUser } = await import('../src/data/store');
type App = ConstructorParameters<typeof GroupSession>[1];

const fakeApp = { profile: { id: 'me', name: 'Me', color: '#1F6B55', createdAt: 0 }, renameRef() {} } as unknown as App;
const sessions: InstanceType<typeof GroupSession>[] = [];
function session() {
  const s = new GroupSession({ id: 'aaaaaaaaaaaaaaaaaaaa', secret: 's'.repeat(24), name: 'G', joinedAt: 0 }, fakeApp);
  sessions.push(s);
  return s;
}
afterEach(() => {
  sessions.splice(0).forEach((s) => s.destroy());
});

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
