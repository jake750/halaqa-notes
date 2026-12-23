import { describe, expect, it } from 'vitest';
import {
  addCard,
  buildQueue,
  cardKey,
  createGroupDoc,
  createPersonalDoc,
  createScheduler,
  ensureProfile,
  forecast,
  maturity,
  recordReview,
  retention,
  reviewLog,
  reviewsMap,
  reviewsPerDay,
  startOfDay,
  streak,
  updateSettings,
  listCards,
  type ReviewLogEntry,
} from '../src';
import { applyTextDiff, decodeBase64, encodeBase64, formatInterval, fromBase64, randomId, toBase64 } from '../src';
import * as Y from 'yjs';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 2, 10, 12);

describe('daily queue', () => {
  it('due cards first, then new cards capped per day', () => {
    const me = createPersonalDoc();
    ensureProfile(me);
    updateSettings(me, { newPerDay: 2 });
    const group = createGroupDoc();
    for (let i = 0; i < 5; i++) addCard(group, { noteId: 'n', front: `Q${i}`, back: 'A', by: 'x', id: `c${i}`, now: i });
    const s = createScheduler();
    const reviewed = s.grade(s.newState(T0 - 5 * DAY), 3, T0 - 5 * DAY, cardKey('g', 'c4'));
    recordReview(me, cardKey('g', 'c4'), { ...reviewed.state, dueAt: T0 - DAY }, reviewed.log);

    const queue = buildQueue(me, [{ groupId: 'g', cards: listCards(group) }], T0, startOfDay(T0, 0));
    expect(queue.map((q) => q.card.id)).toEqual(['c4', 'c0', 'c1']);
  });

  it('new cards introduced today count against the cap', () => {
    const me = createPersonalDoc();
    updateSettings(me, { newPerDay: 1 });
    const group = createGroupDoc();
    addCard(group, { noteId: 'n', front: 'a', back: 'b', by: 'x', id: 'c1', now: 1 });
    addCard(group, { noteId: 'n', front: 'a', back: 'b', by: 'x', id: 'c2', now: 2 });
    const s = createScheduler();
    const r = s.grade(s.newState(T0), 3, T0, cardKey('g', 'c1'));
    recordReview(me, cardKey('g', 'c1'), r.state, r.log);
    const queue = buildQueue(me, [{ groupId: 'g', cards: listCards(group) }], T0 + 1, startOfDay(T0, 0));
    expect(queue.map((q) => q.card.id)).toEqual([]);
  });
});

describe('stats', () => {
  const log = (daysAgo: number, grade: 1 | 2 | 3 | 4, prevState = 2): ReviewLogEntry => ({
    cardKey: 'k',
    grade,
    at: T0 - daysAgo * DAY,
    prevState,
    scheduledDays: 1,
  });

  it('streak counts consecutive days and tolerates no review yet today', () => {
    expect(streak([log(0, 3), log(1, 3), log(2, 3), log(4, 3)], T0, 0)).toBe(3);
    expect(streak([log(1, 3), log(2, 3)], T0, 0)).toBe(2);
    expect(streak([log(3, 3)], T0, 0)).toBe(0);
  });

  it('reviews per day, retention, maturity, forecast', () => {
    const entries = [log(0, 3), log(0, 1), log(1, 4), log(9, 3, 0)];
    const per = reviewsPerDay(entries, T0, 7, 0);
    expect(per).toHaveLength(7);
    expect(per[6]!.count).toBe(2);
    expect(per[5]!.count).toBe(1);
    expect(retention(entries, T0)).toBeCloseTo(2 / 3);
    expect(retention([], T0)).toBeNull();
    const s = createScheduler();
    const young = { ...s.grade(s.newState(T0), 4, T0).state, scheduledDays: 5 };
    expect(maturity([undefined, young, { ...young, scheduledDays: 40 }])).toEqual({ new: 1, learning: 0, young: 1, mature: 1 });
    expect(forecast([{ ...young, dueAt: T0 - DAY }, { ...young, dueAt: T0 + 2 * DAY }], T0, 7, 0)).toEqual([1, 0, 1, 0, 0, 0, 0]);
  });

  it('review state and log live in a Yjs doc and sync between my devices', () => {
    const phone = createPersonalDoc();
    const laptop = createPersonalDoc();
    const s = createScheduler();
    const r = s.grade(s.newState(T0), 3, T0, 'g/c');
    recordReview(phone, 'g/c', r.state, r.log);
    Y.applyUpdate(laptop, Y.encodeStateAsUpdate(phone));
    expect(reviewsMap(laptop).get('g/c')).toEqual(r.state);
    expect(reviewLog(laptop).length).toBe(1);
  });
});

describe('utilities', () => {
  it('text diff produces minimal edits and keeps emoji intact', () => {
    const doc = new Y.Doc();
    const t = doc.getText('t');
    applyTextDiff(t, 'Krebs cycle');
    const deltas: unknown[] = [];
    t.observe((e) => deltas.push(e.delta));
    applyTextDiff(t, 'Krebs acid cycle');
    applyTextDiff(t, 'Krebs acid cycle 🧠');
    expect(deltas).toEqual([[{ retain: 6 }, { insert: 'acid ' }], [{ retain: 16 }, { insert: ' 🧠' }]]);
    applyTextDiff(t, 'Krebs acid cycle 🧪');
    expect(t.toString()).toBe('Krebs acid cycle 🧪');
    expect(t.toString().endsWith('\u{1F9EA}')).toBe(true);
  });

  it('base64 round-trips arbitrary bytes', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) & 255);
      expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
    }
    expect(toBase64(new TextEncoder().encode('Halaqa'))).toBe('SGFsYXFh');
  });

  it('the portable base64 matches the reference on every length, past one slice of the output', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6143, 6144, 6145, 50_000]) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 131 + (i >> 8) + n) & 255);
      const text = Buffer.from(bytes).toString('base64');
      expect(encodeBase64(bytes)).toBe(text);
      expect(Buffer.compare(decodeBase64(text), bytes)).toBe(0);
      expect(Buffer.compare(fromBase64(` ${text}\n`), bytes)).toBe(0);
    }
  });

  it('intervals switch to the next unit instead of showing 60m, 24h or 30d', () => {
    const [m, h, d] = [60_000, 3_600_000, 86_400_000];
    const cases: [number, string][] = [
      [0.5 * m, 'now'],
      [1 * m, '1m'],
      [59.4 * m, '59m'],
      [59.7 * m, '1h'],
      [23.4 * h, '23h'],
      [23.8 * h, '1d'],
      [29.4 * d, '29d'],
      [29.8 * d, '1mo'],
      [76 * d, '2.5mo'],
      [364 * d, '1y'],
      [440 * d, '1.2y'],
      [Number.NaN, 'now'],
    ];
    for (const [ms, text] of cases) expect(formatInterval(ms), `${ms / d} days`).toBe(text);
  });

  it('ids are url-safe and unique', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => randomId()));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^[0-9A-Za-z]{12}$/);
  });
});

describe('profile backup and recovery', () => {
  it('restores identity, groups and reviews on a new device, and the identity wins after syncing back', async () => {
    const core = await import('../src');
    const Yjs = await import('yjs');
    const phone = core.createPersonalDoc();
    const me = core.ensureProfile(phone);
    core.updateProfile(phone, { name: 'Amal' });
    const secret = core.ensureSyncSecret(phone, () => core.randomSecret());
    core.rememberGroup(phone, { id: 'g1', secret: 's'.repeat(24), name: 'Bio', joinedAt: 1 });
    core.reviewsMap(phone).set('g1/c1', { dueAt: 5 } as never);

    // The laptop already started its own profile and joined another group.
    const laptop = core.createPersonalDoc();
    core.ensureProfile(laptop);
    core.rememberGroup(laptop, { id: 'g2', secret: 't'.repeat(24), name: 'Chem', joinedAt: 2 });

    const restored = core.restoreProfileFrom(laptop, phone, secret);
    expect(restored.id).toBe(me.id);
    expect(restored.name).toBe('Amal');
    expect(core.listGroups(laptop).map((g) => g.id).sort()).toEqual(['g1', 'g2']);
    expect(core.reviewsMap(laptop).get('g1/c1')).toEqual({ dueAt: 5 });
    expect(core.getSyncSecret(laptop)).toBe(secret);

    // Both devices now share the private room: after syncing, both keep the phone's identity.
    Yjs.applyUpdate(phone, Yjs.encodeStateAsUpdate(laptop));
    Yjs.applyUpdate(laptop, Yjs.encodeStateAsUpdate(phone));
    expect(core.getProfile(phone)!.id).toBe(me.id);
    expect(core.getProfile(laptop)!.id).toBe(me.id);
  });

  it('builds and parses recovery links', async () => {
    const core = await import('../src');
    const secret = core.randomSecret();
    const url = core.recoveryUrl('https://example.dev/', secret);
    expect(url).toBe(`https://example.dev/restore#p=${secret}`);
    expect(core.parseRecovery(url)).toBe(secret);
    expect(core.parseRecovery(secret)).toBe(secret);
    expect(core.parseRecovery('https://example.dev/restore#p=short')).toBeNull();
    // A link that lost its last characters must not open (and then use) an empty room.
    expect(core.parseRecovery(url.slice(0, -2))).toBeNull();
  });

  it('says why a recovery link cannot be opened with a code the app can translate', async () => {
    const core = await import('../src');
    const run = () => core.restoreProfileFrom(core.createPersonalDoc(), core.createPersonalDoc(), core.randomSecret());
    expect(run).toThrow(core.RestoreError);
    expect(run).toThrow('no-profile');
  });
});
