import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import YProvider from 'y-partyserver/provider';
import {
  authenticateOnConnect,
  createGroupDoc,
  createNote,
  listVersions,
  noteFragment,
  notePlainText,
  randomSecret,
  roomIdFor,
  saveVersion,
  stateVectorCovers,
  fromBase64,
  versionText,
} from '@halaqa/core';

const base = () => process.env.SYNC_URL ?? 'http://127.0.0.1:8799';
const host = () => new URL(base()).host;
const protocol = () => (base().startsWith('https') ? 'wss' : 'ws');

const providers: YProvider[] = [];
afterEach(() => {
  for (const p of providers.splice(0)) p.destroy();
});

function connect(doc: Y.Doc, secret: string): YProvider {
  // No key in the URL: it is sent as the first message.
  const provider = new YProvider(host(), roomIdFor(secret), doc, {
    party: 'group-room',
    protocol: protocol(),
    disableBc: true,
    connect: false,
  });
  authenticateOnConnect(provider, secret);
  void provider.connect();
  providers.push(provider);
  return provider;
}

/** Ask the server for something over the custom-message channel and wait for the reply. */
function ask(p: YProvider, message: string, replyPrefix: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no reply to ${message}`)), 10_000);
    const handler = (reply: string) => {
      if (!reply.startsWith(replyPrefix)) return;
      clearTimeout(timer);
      p.off('custom-message', handler);
      resolve(reply.slice(replyPrefix.length));
    };
    p.on('custom-message', handler);
    p.sendMessage(message);
  });
}

/** Open a raw socket to a room and report how the server ends it. */
function rawSocket(room: string, first?: string | Uint8Array): Promise<{ code: number; got: number }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${protocol()}://${host()}/parties/group-room/${room}`);
    let got = 0;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (typeof first === 'string') ws.send(first);
      else if (first) ws.send(first.buffer as ArrayBuffer);
    };
    ws.onmessage = () => got++;
    ws.onclose = (e) => resolve({ code: e.code, got });
    setTimeout(() => {
      ws.close();
    }, 3000);
  });
}

const synced = (p: YProvider) =>
  new Promise<void>((resolve, reject) => {
    if (p.synced) return resolve();
    const timer = setTimeout(() => reject(new Error('sync timeout')), 15_000);
    p.on('sync', (ok: boolean) => {
      if (ok) {
        clearTimeout(timer);
        resolve();
      }
    });
  });

async function eventually(check: () => boolean, ms = 10_000) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 50));
  }
}

function paragraph(text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

describe('sync server (real Durable Object)', () => {
  it('relays live edits between two devices', async () => {
    const secret = randomSecret();
    const phone = createGroupDoc();
    const laptop = createGroupDoc();
    const a = connect(phone, secret);
    const b = connect(laptop, secret);
    await Promise.all([synced(a), synced(b)]);
    const id = createNote(phone, { by: 'phone', title: 'Live' });
    noteFragment(phone, id).insert(0, [paragraph('typed on the phone')]);
    await eventually(() => notePlainText(laptop, id) === 'typed on the phone');
  });

  it('merges edits made offline when the device reconnects, and persists for newcomers', async () => {
    const secret = randomSecret();
    const phone = createGroupDoc();
    const laptop = createGroupDoc();
    const a = connect(phone, secret);
    const b = connect(laptop, secret);
    await Promise.all([synced(a), synced(b)]);
    const id = createNote(phone, { by: 'phone', title: 'Offline' });
    noteFragment(phone, id).insert(0, [paragraph('base')]);
    await eventually(() => notePlainText(laptop, id) === 'base');

    // The phone loses its connection (the app tears the provider down when offline).
    a.destroy();
    // Both edit the same paragraph; the phone is offline.
    const phoneText = (noteFragment(phone, id).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    phoneText.insert(0, 'offline-phone ');
    const laptopText = (noteFragment(laptop, id).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    laptopText.insert(laptopText.length, ' online-laptop');
    await new Promise((r) => setTimeout(r, 300));
    expect(notePlainText(laptop, id)).toBe('base online-laptop');

    await synced(connect(phone, secret));
    await eventually(() => notePlainText(laptop, id) === notePlainText(phone, id) && notePlainText(phone, id).includes('online-laptop'), 15_000);
    expect(notePlainText(phone, id)).toBe('offline-phone base online-laptop');

    // A third device that was never online before gets the merged state from the server.
    const tablet = createGroupDoc();
    await synced(connect(tablet, secret));
    await eventually(() => notePlainText(tablet, id) === 'offline-phone base online-laptop');
  });

  it('keeps deleted content so late joiners can open old versions', async () => {
    const secret = randomSecret();
    const a = createGroupDoc();
    await synced(connect(a, secret));
    const id = createNote(a, { by: 'a' });
    noteFragment(a, id).insert(0, [paragraph('draft one')]);
    const v = saveVersion(a, { noteId: id, by: 'a', byName: 'A' })!;
    noteFragment(a, id).delete(0, 1);
    noteFragment(a, id).insert(0, [paragraph('draft two')]);
    await new Promise((r) => setTimeout(r, 500));

    const late = createGroupDoc();
    await synced(connect(late, secret));
    await eventually(() => notePlainText(late, id) === 'draft two');
    const lateVersion = listVersions(late, id).find((x) => x.id === v.id)!;
    expect(versionText(late, lateVersion)).toBe('draft one');
  });

  it('sends nothing to a socket without the group key, and closes it on a wrong key', async () => {
    const secret = randomSecret();
    const doc = createGroupDoc();
    const p = connect(doc, secret);
    await synced(p);
    createNote(doc, { by: 'a', title: 'secret notes' });
    await new Promise((r) => setTimeout(r, 300));
    const room = roomIdFor(secret);

    const wrong = await rawSocket(room, `__YPS:auth:${randomSecret()}`);
    expect(wrong.code).toBe(4401);
    expect(wrong.got).toBe(0);

    // Silent socket: no document data, no presence.
    const silent = await rawSocket(room);
    expect(silent.got).toBe(0);

    const right = await rawSocket(room, `__YPS:auth:${secret}`);
    expect(right.got).toBeGreaterThan(0);

    // Malformed room ids never reach a Durable Object.
    const res = await fetch(`${base()}/parties/group-room/not-a-room`, { headers: { upgrade: 'websocket' } }).catch(() => null);
    expect(res === null || res.status === 404).toBe(true);
  });

  it('confirms when the server has every edit of this device', async () => {
    const secret = randomSecret();
    const doc = createGroupDoc();
    const p = connect(doc, secret);
    await synced(p);
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [paragraph('acked?')]);
    const sv = fromBase64(await ask(p, 'sv', 'sv:'));
    expect(stateVectorCovers(sv, Y.encodeStateVector(doc))).toBe(true);
    // A local edit the server can't have yet is detected.
    p.disconnect();
    noteFragment(doc, id).insert(1, [paragraph('offline')]);
    expect(stateVectorCovers(sv, Y.encodeStateVector(doc))).toBe(false);
  });

  it('keeps hourly server backups that rebuild the group as it was', async () => {
    const secret = randomSecret();
    const doc = createGroupDoc();
    const p = connect(doc, secret);
    await synced(p);
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [paragraph('precious')]);
    let list: { at: number }[] = [];
    for (let i = 0; i < 20 && list.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 700));
      list = JSON.parse(await ask(p, 'backups', 'backups:')) as { at: number }[];
    }
    expect(list.length).toBeGreaterThan(0);
    const reply = await ask(p, `backup:${list[0]!.at}`, `backup:${list[0]!.at}:`);
    // Someone wipes the note; the backup still rebuilds it.
    noteFragment(doc, id).delete(0, 1);
    const old = Y.createDocFromSnapshot(doc, Y.decodeSnapshotV2(fromBase64(reply)), createGroupDoc());
    expect(notePlainText(old, id)).toBe('precious');
  });

  it('closes a socket that sends an oversized frame', async () => {
    const secret = randomSecret();
    const big = new Uint8Array(3 * 1024 * 1024);
    const res = await rawSocket(roomIdFor(secret), big);
    expect([1009, 1006, 1011]).toContain(res.code);
  });

  it('answers health checks and 404s unknown routes', async () => {
    const res = await fetch(`${base()}/health`);
    expect(await res.json()).toMatchObject({ ok: true });
    expect((await fetch(`${base()}/nope`)).status).toBe(404);
  });
});
