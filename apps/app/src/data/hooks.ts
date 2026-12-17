import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import {
  buildQueue,
  getProfile,
  getSettings,
  listGroups,
  reviewLog,
  reviewsMap,
  startOfDay,
  type Card,
  type GroupRef,
  type Member,
  type NoteMeta,
  type Profile,
  type QueueItem,
  type ReviewLogEntry,
  type ReviewState,
  type StudySettings,
} from '@halaqa/core';
import type { Channel, GroupInfo, NotePreview, VersionInfo } from './group-index';
import { getStore, type GroupSession, type PresenceEntry, type SyncStatus } from './store';

/*
 * Every hook here reads through useSyncExternalStore and gets back a snapshot that keeps
 * its identity until the data behind it changes (GroupIndex and GroupSession cache them).
 * That is what lets the React Compiler memoise safely, and what keeps a remote caret
 * moving from re-rendering anything but the presence avatars.
 */

const EMPTY: never[] = [];

/**
 * Derive a value from the small personal Y.Doc. Re-renders only when the derived value
 * changes (compared structurally; the personal doc changes only on reviews and settings).
 */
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

/** Combine one cached value per group into a list that keeps its identity when no part changed. */
function useAcrossGroups<T, R>(
  channels: readonly Channel[],
  part: (s: GroupSession) => T,
  combine: (parts: { session: GroupSession; value: T }[]) => R,
): R {
  const sessions = useSessions();
  const cache = useRef<{ sessions: readonly GroupSession[]; parts: unknown[]; value: R } | null>(null);
  const channelKey = channels.join(',');
  const subscribe = useCallback(
    (fn: () => void) => {
      const offs = sessions.map((s) => s.index.subscribe(channelKey.split(',') as Channel[], fn));
      return () => offs.forEach((off) => off());
    },
    [sessions, channelKey],
  );
  const get = () => {
    const parts = sessions.map((session) => ({ session, value: part(session) }));
    const prev = cache.current;
    if (prev && prev.sessions === sessions && parts.every((p, i) => prev.parts[i] === p.value)) return prev.value;
    const value = combine(parts);
    cache.current = { sessions, parts: parts.map((p) => p.value), value };
    return value;
  };
  return useSyncExternalStore(subscribe, get, get);
}

/** All decks across groups (re-renders only when cards or group names change). */
export function useDecks(): DeckInfo[] {
  return useAcrossGroups(
    ['cards', 'meta'],
    (s) => s.index.cards(),
    (parts) => parts.map(({ session, value }) => ({ groupId: session.id, groupName: session.index.info().name, cards: value })),
  );
}

export function useReviewData(): { reviews: Record<string, ReviewState>; log: ReviewLogEntry[]; settings: StudySettings } {
  const personal = getStore().personal;
  return (
    useYSelector(personal, (d) => ({
      reviews: reviewsMap(d).toJSON() as Record<string, ReviewState>,
      log: reviewLog(d).toArray(),
      settings: getSettings(d),
    })) ?? { reviews: {}, log: [], settings: getSettings(personal) }
  );
}

/** Today's queue, rebuilt only when cards, reviews or the minute change. */
export function useQueue(): { queue: QueueItem[]; decks: DeckInfo[] } {
  const decks = useDecks();
  const { reviews, log, settings } = useReviewData();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const personal = getStore().personal;
  const [state, setState] = useState(() => ({ decks, reviews, log, settings, now, queue: buildQueue(personal, decks, now, startOfDay(now)) }));
  if (state.decks !== decks || state.reviews !== reviews || state.log !== log || state.settings !== settings || state.now !== now) {
    const next = { decks, reviews, log, settings, now, queue: buildQueue(personal, decks, now, startOfDay(now)) };
    setState(next);
    return { queue: next.queue, decks };
  }
  return { queue: state.queue, decks };
}

export interface NoteSummary extends NotePreview {
  groupId: string;
  groupName: string;
}

/** Notes of all groups with a text preview, newest first. */
function useAllNoteSummaries(): NoteSummary[] {
  return useAcrossGroups(
    ['notes', 'previews', 'cards', 'meta'],
    (s) => s.index.summaries(),
    (parts) =>
      parts
        .flatMap(({ session, value }) => value.map((n) => ({ ...n, groupId: session.id, groupName: session.index.info().name })))
        .sort((a, b) => b.updatedAt - a.updatedAt),
  );
}

/** Notes of one group (or all groups) with a text preview, newest first. */
export function useNoteSummaries(groupId?: string): NoteSummary[] {
  const all = useAllNoteSummaries();
  const [scoped, setScoped] = useState(() => ({ all, groupId, value: groupId ? all.filter((n) => n.groupId === groupId) : all }));
  if (scoped.all !== all || scoped.groupId !== groupId) {
    const next = { all, groupId, value: groupId ? all.filter((n) => n.groupId === groupId) : all };
    setScoped(next);
    return next.value;
  }
  return scoped.value;
}
