import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import { AppState } from 'react-native';
import {
  buildQueue,
  getProfile,
  listGroups,
  startOfDay,
  type Card,
  type GroupRef,
  type Member,
  type NoteMeta,
  type Profile,
  type QueueItem,
} from '@halaqa/core';
import type { Channel, GroupInfo, NotePreview, VersionInfo } from './group-index';
import type { ReviewData } from './personal-index';
import { getStore, type GroupSession, type PresenceEntry, type SyncStatus } from './store';

/*
 * Every hook here reads through useSyncExternalStore and gets back a snapshot that keeps
 * its identity until the data behind it changes (GroupIndex and GroupSession cache them).
 * That is what lets the React Compiler memoise safely, and what keeps a remote caret
 * moving from re-rendering anything but the presence avatars.
 */

const EMPTY: never[] = [];

/** Bumped on every update of a doc, so selectors only recompute after a real change. */
const docVersions = new WeakMap<Y.Doc, number>();
function trackDoc(doc: Y.Doc): number {
  const version = docVersions.get(doc);
  if (version !== undefined) return version;
  docVersions.set(doc, 0);
  doc.on('update', () => docVersions.set(doc, (docVersions.get(doc) ?? 0) + 1));
  return 0;
}

/** Structural equality for the plain data selectors return (objects, arrays, primitives). */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => k in rb && sameValue(ra[k], rb[k]));
}

/**
 * Subscribe to a value derived from a (personal) Y.Doc. The selector runs again only after
 * the doc changed (or the selector itself did), and an equal result keeps the previous
 * object, so components re-render only when what they show changed.
 */
export function useYSelector<T>(doc: Y.Doc | undefined, select: (doc: Y.Doc) => T): T | undefined {
  const cache = useRef<{ doc: Y.Doc; select: (doc: Y.Doc) => T; version: number; value: T } | null>(null);
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!doc) return () => {};
      trackDoc(doc); // registered before `fn`, so the version is already bumped when fn runs
      doc.on('update', fn);
      return () => doc.off('update', fn);
    },
    [doc],
  );
  const getSnapshot = () => {
    if (!doc) return undefined;
    const version = trackDoc(doc);
    const prev = cache.current;
    if (prev && prev.doc === doc && prev.select === select && prev.version === version) return prev.value;
    const value = select(doc);
    if (prev && prev.doc === doc && sameValue(prev.value, value)) {
      cache.current = { doc, select, version, value: prev.value };
      return prev.value;
    }
    cache.current = { doc, select, version, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export type AppReady = 'loading' | 'ready' | 'error';

export function useAppReady(): AppReady {
  const [state, setState] = useState<AppReady>('loading');
  useEffect(() => {
    let live = true;
    getStore().ready.then(
      () => live && setState('ready'),
      () => live && setState('error'),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** The groups opened on this device (changes only when one is opened or left). */
export function useSessions(): readonly GroupSession[] {
  const store = getStore();
  const get = () => store.sessionList;
  return useSyncExternalStore(store.subscribe, get, get);
}

export function useProfile(): Profile {
  const store = getStore();
  return useYSelector(store.personal, (d) => getProfile(d)) ?? store.profile;
}

export function useGroupRefs(): GroupRef[] {
  return useYSelector(getStore().personal, (d) => listGroups(d)) ?? EMPTY;
}

/** Is this one of the person's groups, even if its notes are still loading from the device? */
export function useIsMyGroup(groupId: string | undefined): boolean {
  return useGroupRefs().some((g) => g.id === groupId);
}

export function useSession(groupId: string | undefined): GroupSession | undefined {
  const sessions = useSessions();
  return groupId ? sessions.find((s) => s.id === groupId) : undefined;
}

/** Read a cached view of one group, re-rendering only when one of `channels` changes. */
function useIndex<T>(session: GroupSession | undefined, channels: readonly Channel[], read: (s: GroupSession) => T, fallback: T): T {
  const channelKey = channels.join(',');
  const subscribe = useCallback(
    (fn: () => void) => (session ? session.index.subscribe(channelKey.split(',') as Channel[], fn) : () => {}),
    [session, channelKey],
  );
  const get = () => (session ? read(session) : fallback);
  return useSyncExternalStore(subscribe, get, get);
}

export function useGroupInfo(groupId: string | undefined): GroupInfo | undefined {
  const session = useSession(groupId);
  return useIndex(session, ['meta'], (s) => s.index.info(), undefined);
}

export function useNotes(groupId: string | undefined, trashed = false): NoteMeta[] {
  const session = useSession(groupId);
  return useIndex(session, ['notes'], (s) => s.index.notes(trashed), EMPTY);
}

export function useNote(groupId: string | undefined, noteId: string | undefined): NoteMeta | null {
  const session = useSession(groupId);
  return useIndex(session, ['notes'], (s) => (noteId ? s.index.note(noteId) : null), null);
}

export function useMembers(groupId: string | undefined): Member[] {
  const session = useSession(groupId);
  return useIndex(session, ['members'], (s) => s.index.members(), EMPTY);
}

export function useCards(groupId: string | undefined, noteId?: string): Card[] {
  const session = useSession(groupId);
  return useIndex(session, ['cards'], (s) => s.index.cards(noteId), EMPTY);
}

export function useVersions(groupId: string | undefined, noteId: string | undefined): VersionInfo[] {
  const session = useSession(groupId);
  return useIndex(session, ['versions'], (s) => (noteId ? s.index.versions(noteId) : EMPTY), EMPTY);
}

export interface SyncSummary {
  state: SyncStatus['state'];
  unsynced: boolean;
  hasSyncedOnce: boolean;
  full: boolean;
}

const ALL_SYNCED: SyncSummary = { state: 'synced', unsynced: false, hasSyncedOnce: true, full: false };

/** Calm, aggregated sync status of one group or all of them. */
export function useSync(groupId?: string): SyncSummary {
  const sessions = useSessions();
  const cache = useRef<{ key: string; value: SyncSummary }>({ key: '', value: ALL_SYNCED });
  const subscribe = useCallback(
    (fn: () => void) => {
      const offs = sessions.filter((s) => !groupId || s.id === groupId).map((s) => s.subscribeStatus(fn));
      return () => offs.forEach((off) => off());
    },
    [sessions, groupId],
  );
  const get = () => {
    const states = sessions.filter((s) => !groupId || s.id === groupId).map((s) => s.status);
    if (states.length === 0) return ALL_SYNCED;
    const value: SyncSummary = {
      state: states.some((s) => s.state === 'offline') ? 'offline' : states.some((s) => s.state === 'connecting') ? 'connecting' : 'synced',
      unsynced: states.some((s) => s.unsynced),
      hasSyncedOnce: states.every((s) => s.hasSyncedOnce),
      full: states.some((s) => s.full),
    };
    const key = JSON.stringify(value);
    if (key !== cache.current.key) cache.current = { key, value };
    return cache.current.value;
  };
  return useSyncExternalStore(subscribe, get, get);
}

/** Who else is in this group right now (ignores caret moves). */
export function usePresence(groupId: string | undefined): PresenceEntry[] {
  const session = useSession(groupId);
  const subscribe = useCallback((fn: () => void) => (session ? session.subscribePresence(fn) : () => {}), [session]);
  const get = () => session?.presence() ?? EMPTY;
  return useSyncExternalStore(subscribe, get, get);
}

export interface DeckInfo {
  groupId: string;
  groupName: string;
  cards: Card[];
}

/**
 * A view built from every group. It lives outside React, so all the components that show it
 * share one copy, rebuilt once when a part of it changed (not once per component).
 */
function acrossGroups<T, R>(channels: readonly Channel[], part: (s: GroupSession) => T, combine: (parts: { session: GroupSession; value: T }[]) => R) {
  let cache: { sessions: readonly GroupSession[]; parts: unknown[]; value: R } | null = null;
  const get = () => {
    const sessions = getStore().sessionList;
    const parts = sessions.map((session) => ({ session, value: part(session) }));
    if (cache && cache.sessions === sessions && parts.every((p, i) => cache!.parts[i] === p.value)) return cache.value;
    const value = combine(parts);
    cache = { sessions, parts: parts.map((p) => p.value), value };
    return value;
  };
  return function useView(): R {
    const sessions = useSessions();
    const subscribe = useCallback(
      (fn: () => void) => {
        const offs = sessions.map((s) => s.index.subscribe(channels, fn));
        return () => offs.forEach((off) => off());
      },
      [sessions],
    );
    return useSyncExternalStore(subscribe, get, get);
  };
}

/** Everything a deck row shows, as one cached object per group (the name is part of it, so a rename shows). */
const deckOf = new WeakMap<GroupSession, DeckInfo>();
function deck(s: GroupSession): DeckInfo {
  const prev = deckOf.get(s);
  const cards = s.index.liveCards();
  const groupName = s.index.info().name;
  if (prev && prev.cards === cards && prev.groupName === groupName) return prev;
  const next = { groupId: s.id, groupName, cards };
  deckOf.set(s, next);
  return next;
}

/** All decks across groups (re-renders only when cards, group names or the trash change). */
export const useDecks = acrossGroups(['cards', 'meta', 'notes'], deck, (parts): DeckInfo[] => parts.map((p) => p.value));

export function useReviewData(): ReviewData {
  const index = getStore().personalIndex;
  return useSyncExternalStore(index.subscribe, index.read, index.read);
}

/** One clock for the whole app: it ticks every minute, and at once when the app comes back to the front. */
const clock = {
  now: Date.now(),
  listeners: new Set<() => void>(),
  tick(): void {
    clock.now = Date.now();
    clock.listeners.forEach((fn) => fn());
  },
  subscribe(fn: () => void): () => void {
    if (clock.listeners.size === 0) {
      clock.now = Date.now();
      const timer = setInterval(clock.tick, 60_000);
      const app = AppState.addEventListener('change', (state) => {
        if (state === 'active') clock.tick();
      });
      clock.stop = () => {
        clearInterval(timer);
        app.remove();
      };
    }
    clock.listeners.add(fn);
    return () => {
      clock.listeners.delete(fn);
      if (clock.listeners.size === 0) clock.stop();
    };
  },
  stop: () => {},
};

/** The current time, refreshed every minute (dates and "5 min ago" would otherwise freeze at the first render). */
export function useNow(): number {
  const get = () => clock.now;
  return useSyncExternalStore(clock.subscribe, get, get);
}

let lastQueue: { decks: DeckInfo[]; data: ReviewData; now: number; queue: QueueItem[] } | null = null;

/** Today's queue, rebuilt only when cards, reviews or the minute change, and once for everyone who shows it. */
export function useQueue(): { queue: QueueItem[]; decks: DeckInfo[] } {
  const decks = useDecks();
  const data = useReviewData();
  const now = useNow();
  return { queue: queueFor(decks, data, now), decks };
}

function queueFor(decks: DeckInfo[], data: ReviewData, now: number): QueueItem[] {
  if (lastQueue && lastQueue.decks === decks && lastQueue.data === data && lastQueue.now === now) return lastQueue.queue;
  const queue = buildQueue(getStore().personal, decks, now, startOfDay(now));
  lastQueue = { decks, data, now, queue };
  return queue;
}

export interface NoteSummary extends NotePreview {
  groupId: string;
  groupName: string;
}

/** Rows keep their object while the note behind them is unchanged, so typing in one note re-renders one row. */
const summaryRows = new WeakMap<GroupSession, { groupName: string; from: Map<string, NotePreview>; rows: Map<string, NoteSummary>; list: NoteSummary[]; source: NotePreview[] }>();
function summaries(s: GroupSession): NoteSummary[] {
  const source = s.index.summaries();
  const groupName = s.index.info().name;
  const prev = summaryRows.get(s);
  if (prev && prev.source === source && prev.groupName === groupName) return prev.list;
  const from = new Map<string, NotePreview>();
  const rows = new Map<string, NoteSummary>();
  const list = source.map((n) => {
    const old = prev?.groupName === groupName ? prev.from.get(n.id) : undefined;
    const row = old && sameValue(old, n) ? prev!.rows.get(n.id)! : { ...n, groupId: s.id, groupName };
    from.set(n.id, n);
    rows.set(n.id, row);
    return row;
  });
  summaryRows.set(s, { groupName, from, rows, list, source });
  return list;
}

/** Notes of all groups with a text preview, newest first. */
export const useAllNotes = acrossGroups(['notes', 'previews', 'cards', 'meta'], summaries, (parts) =>
  parts.flatMap((p) => p.value).sort((a, b) => b.updatedAt - a.updatedAt),
);

/** Notes of one group with a text preview, newest first. Typing in another group doesn't touch it. */
export function useGroupNotes(groupId: string | undefined): NoteSummary[] {
  const session = useSession(groupId);
  return useIndex(session, ['notes', 'previews', 'cards', 'meta'], summaries, EMPTY);
}
