'use no memo';
// These hooks read a mutable store (Yjs docs, live sessions) and re-render through
// useSyncExternalStore. The React Compiler would cache those reads on the store's
// identity, which never changes, so it is turned off for this file.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import {
  buildQueue,
  getSettings,
  listCards,
  listGroups,
  listMembers,
  listNotes,
  listVersions,
  getNote,
  notePlainText,
  reviewLog,
  reviewsMap,
  startOfDay,
  groupMeta,
  type Card,
  type GroupRef,
  type Member,
  type NoteMeta,
  type QueueItem,
  type ReviewLogEntry,
  type ReviewState,
  type StudySettings,
  type Version,
} from '@halaqa/core';
import { getStore, type GroupSession, type PresenceEntry, type SyncState } from './store';

/**
 * Subscribe a component to a Y.Doc and derive a value from it. The selector runs again
 * after each change, and the component re-renders only when the derived value changes
 * (compared with `isEqual`, structural JSON by default).
 */
export function useYSelector<T>(doc: Y.Doc | undefined, select: (doc: Y.Doc) => T, deps: unknown[] = []): T | undefined {
  const cache = useRef<{ key: string; value: T | undefined } | null>(null);
  // The selector is re-created on every render; only re-run it when its inputs change.
  const depsKey = JSON.stringify(deps);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const selectStable = useCallback((d: Y.Doc) => select(d), [depsKey]);
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!doc) return () => {};
      const handler = () => fn();
      doc.on('update', handler);
      return () => doc.off('update', handler);
    },
    [doc],
  );
  const getSnapshot = useCallback(() => {
    if (!doc) return undefined;
    const value = selectStable(doc);
    const key = JSON.stringify(value);
    if (cache.current && cache.current.key === key) return cache.current.value;
    cache.current = { key, value };
    return value;
  }, [doc, selectStable]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useAppReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    getStore().ready.then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

function useAppVersion(): number {
  const store = getStore();
  return useSyncExternalStore(store.subscribe, () => store.version, () => store.version);
}

export function useProfile() {
  const store = getStore();
  useYSelector(store.personal, (d) => d.getMap('profile').toJSON());
  return store.profile;
}

export function useGroupRefs(): GroupRef[] {
  return useYSelector(getStore().personal, (d) => listGroups(d)) ?? [];
}

export function useSession(groupId: string | undefined): GroupSession | undefined {
  useAppVersion();
  return groupId ? getStore().session(groupId) : undefined;
}

export function useGroupInfo(groupId: string | undefined) {
  const session = useSession(groupId);
  return useYSelector(session?.doc, (d) => {
    const meta = groupMeta(d);
    return { name: String(meta.get('name') ?? ''), emoji: String(meta.get('emoji') ?? ''), createdAt: Number(meta.get('createdAt') ?? 0) };
  });
}

export function useNotes(groupId: string | undefined, trashed = false): NoteMeta[] {
  const session = useSession(groupId);
  return useYSelector(session?.doc, (d) => listNotes(d, { trashed }), [trashed]) ?? [];
}

export function useNote(groupId: string | undefined, noteId: string | undefined): NoteMeta | null {
  const session = useSession(groupId);
  return useYSelector(session?.doc, (d) => (noteId ? getNote(d, noteId) : null), [noteId]) ?? null;
}

export function useMembers(groupId: string | undefined): Member[] {
  const session = useSession(groupId);
  return useYSelector(session?.doc, (d) => listMembers(d)) ?? [];
}

export function useCards(groupId: string | undefined, noteId?: string): Card[] {
  const session = useSession(groupId);
  return useYSelector(session?.doc, (d) => listCards(d, noteId), [noteId]) ?? [];
}

export function useVersions(groupId: string | undefined, noteId: string | undefined): Omit<Version, 'snap'>[] {
  const session = useSession(groupId);
  return (
    useYSelector(session?.doc, (d) => (noteId ? listVersions(d, noteId).map(({ snap: _snap, ...rest }) => rest) : []), [noteId]) ?? []
  );
}

export interface SyncSummary {
  state: SyncState;
  pending: number;
  hasSyncedOnce: boolean;
}

export function useSync(groupId?: string): SyncSummary {
  useAppVersion();
  const store = getStore();
  const sessions = groupId ? [store.session(groupId)].filter(Boolean) : [...store.sessions.values()];
  if (sessions.length === 0) return { state: 'synced', pending: 0, hasSyncedOnce: true };
  const states = sessions.map((s) => s!.sync);
  const state: SyncState = states.includes('offline') ? 'offline' : states.includes('connecting') ? 'connecting' : 'synced';
  return {
    state,
    pending: sessions.reduce((n, s) => n + s!.pendingOffline, 0),
    hasSyncedOnce: sessions.every((s) => s!.hasSyncedOnce),
  };
}

export function usePresence(groupId: string | undefined): PresenceEntry[] {
  const session = useSession(groupId);
  const [, force] = useState(0);
  useEffect(() => {
    if (!session) return;
    const handler = () => force((n) => n + 1);
    session.awareness.on('change', handler);
    return () => session.awareness.off('change', handler);
  }, [session]);
  return session?.presence() ?? [];
}

export interface DeckInfo {
  groupId: string;
  groupName: string;
  cards: Card[];
}

/** All decks across groups (re-renders when any group or personal doc changes). */
export function useDecks(): DeckInfo[] {
  const version = useAppVersion();
  const store = getStore();
  const [decks, setDecks] = useState<DeckInfo[]>([]);
  useEffect(() => {
    const compute = () =>
      setDecks(
        [...store.sessions.values()].map((s) => ({
          groupId: s.id,
          groupName: String(s.doc.getMap('meta').get('name') ?? s.ref.name),
          cards: listCards(s.doc),
        })),
      );
    compute();
    const offs = [...store.sessions.values()].map((s) => {
      const h = () => compute();
      s.doc.on('update', h);
      return () => s.doc.off('update', h);
    });
    return () => offs.forEach((off) => off());
  }, [store, version]);
  return decks;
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

/** Today's queue, refreshed when cards or reviews change and once a minute. */
export function useQueue(): { queue: QueueItem[]; decks: DeckInfo[] } {
  const decks = useDecks();
  const { reviews, log } = useReviewData();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const personal = getStore().personal;
  // reviews/log are dependencies so the queue recomputes after each answer.
  void reviews;
  void log;
  const queue = buildQueue(personal, decks, now, startOfDay(now));
  return { queue, decks };
}

export interface NoteSummary extends NoteMeta {
  groupId: string;
  groupName: string;
  preview: string;
  cardCount: number;
}

function summarize(session: GroupSession, notes: NoteMeta[]): NoteSummary[] {
  const groupNameValue = String(session.doc.getMap('meta').get('name') ?? session.ref.name);
  const cards = listCards(session.doc);
  return notes.map((n) => ({
    ...n,
    groupId: session.id,
    groupName: groupNameValue,
    preview: notePlainTextSafe(session.doc, n.id),
    cardCount: cards.filter((c) => c.noteId === n.id).length,
  }));
}

function notePlainTextSafe(doc: Y.Doc, noteId: string): string {
  const text = notePlainText(doc, noteId).replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

/** Notes of one group (or all groups) with a text preview, newest first. */
export function useNoteSummaries(groupId?: string): NoteSummary[] {
  const version = useAppVersion();
  const store = getStore();
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  useEffect(() => {
    const sessions = groupId ? [store.session(groupId)].filter((s): s is GroupSession => !!s) : [...store.sessions.values()];
    let frame: ReturnType<typeof setTimeout> | null = null;
    const compute = () => {
      frame = null;
      const all = sessions.flatMap((s) => summarize(s, listNotes(s.doc)));
      all.sort((a, b) => b.updatedAt - a.updatedAt);
      setNotes((prev) => (JSON.stringify(prev) === JSON.stringify(all) ? prev : all));
    };
    compute();
    // Typing produces many updates; recompute previews at most every 250 ms.
    const schedule = () => {
      frame ??= setTimeout(compute, 250);
    };
    const offs = sessions.map((s) => {
      s.doc.on('update', schedule);
      return () => s.doc.off('update', schedule);
    });
    return () => {
      offs.forEach((off) => off());
      if (frame) clearTimeout(frame);
    };
  }, [store, version, groupId]);
  return notes;
}
