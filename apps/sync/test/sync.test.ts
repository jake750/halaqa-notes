import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import YProvider from 'y-partyserver/provider';
import {
  createGroupDoc,
  createNote,
  listVersions,
  noteFragment,
  notePlainText,
  randomSecret,
  roomIdFor,
  saveVersion,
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
  const provider = new YProvider(host(), roomIdFor(secret), doc, {
    party: 'group-room',
    params: { key: secret },
    protocol: protocol(),
    disableBc: true,
  });
  providers.push(provider);
  return provider;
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

  it('rejects a connection without the group secret', async () => {
    const secret = randomSecret();
    const room = roomIdFor(secret);
    const opens = (key: string) =>
      new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`${protocol()}://${host()}/parties/group-room/${room}?key=${key}`);
        ws.onopen = () => {
          ws.close();
          resolve(true);
        };
        ws.onerror = () => resolve(false);
      });
    expect(await opens(randomSecret())).toBe(false);
    expect(await opens(room)).toBe(false);
    expect(await opens('')).toBe(false);
    expect(await opens(secret)).toBe(true);
  });

  it('answers health checks and 404s unknown routes', async () => {
    const res = await fetch(`${base()}/health`);
    expect(await res.json()).toMatchObject({ ok: true });
    expect((await fetch(`${base()}/nope`)).status).toBe(404);
  });
});
