import * as Y from 'yjs';
import { safeTime, type Card } from './group';
import { colorFor, randomId } from './ids';
import type { ReviewLogEntry, ReviewState } from './fsrs';

/**
 * The personal doc is never shared with a group: who I am, which groups I joined
 * (with their secrets), and my review history. Cards are shared, memory is not: two
 * people studying the same deck each get their own FSRS schedule.
 *
 * It is backed up to a private sync room whose key (`syncSecret`) only this person
 * holds. The recovery link carries that key, so the same profile, groups and review
 * schedule can be opened on a new phone or a second device.
 */

export interface Profile {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface GroupRef {
  id: string;
  secret: string;
  name: string;
  joinedAt: number;
}

export interface StudySettings {
  newPerDay: number;
  desiredRetention: number;
}

export const DEFAULT_SETTINGS: StudySettings = { newPerDay: 20, desiredRetention: 0.9 };

/** Range each study setting may take; the scheduler misbehaves outside it (a retention of 0 or 1, for example). */
export const SETTINGS_LIMITS: Record<keyof StudySettings, readonly [min: number, max: number]> = {
  newPerDay: [0, 200],
  desiredRetention: [0.7, 0.97],
};

export const cardKey = (groupId: string, cardId: string): string => `${groupId}/${cardId}`;

export function createPersonalDoc(): Y.Doc {
  return new Y.Doc();
}

const profileMap = (doc: Y.Doc) => doc.getMap<unknown>('profile');
export const groupsMap = (doc: Y.Doc): Y.Map<GroupRef> => doc.getMap('groups');
export const reviewsMap = (doc: Y.Doc): Y.Map<ReviewState> => doc.getMap('reviews');
export const reviewLog = (doc: Y.Doc): Y.Array<ReviewLogEntry> => doc.getArray('log');
const settingsMap = (doc: Y.Doc) => doc.getMap<unknown>('settings');

export function getProfile(doc: Y.Doc): Profile | null {
  const map = profileMap(doc);
  const id = map.get('id');
  if (typeof id !== 'string') return null;
  return {
    id,
    name: String(map.get('name') ?? ''),
    color: String(map.get('color') ?? colorFor(id)),
    createdAt: Number(map.get('createdAt') ?? 0),
  };
}

export function ensureProfile(doc: Y.Doc, now = Date.now()): Profile {
  const existing = getProfile(doc);
  if (existing) return existing;
  const id = randomId(16);
  doc.transact(() => {
    const map = profileMap(doc);
    map.set('id', id);
    map.set('name', '');
    map.set('color', colorFor(id));
    map.set('createdAt', now);
  });
  return getProfile(doc)!;
}

export function updateProfile(doc: Y.Doc, patch: Partial<Pick<Profile, 'name' | 'color'>>): void {
  doc.transact(() => {
    const map = profileMap(doc);
    if (patch.name !== undefined) map.set('name', patch.name);
    if (patch.color !== undefined) map.set('color', patch.color);
  });
}

/** The key of this profile's private backup room, created on first use. */
export function ensureSyncSecret(doc: Y.Doc, make: () => string): string {
  const map = profileMap(doc);
  const existing = map.get('syncSecret');
  if (typeof existing === 'string' && existing.length >= 16) return existing;
  const secret = make();
  map.set('syncSecret', secret);
  return secret;
}

export function getSyncSecret(doc: Y.Doc): string | null {
  const value = profileMap(doc).get('syncSecret');
  return typeof value === 'string' ? value : null;
}

/** Why a recovery link could not be opened. The app turns the code into a sentence in the person's language. */
export class RestoreError extends Error {
  constructor(readonly code: 'no-profile' | 'no-answer') {
    super(code);
    this.name = 'RestoreError';
  }
}

/**
 * Bring a backed-up profile onto this device: merge everything (groups, reviews,
 * settings), then re-set the profile fields *after* the merge so the restored
 * identity wins on every device, whatever the client ids.
 */
export function restoreProfileFrom(doc: Y.Doc, backup: Y.Doc, syncSecret: string): Profile {
  const restored = getProfile(backup);
  if (!restored) throw new RestoreError('no-profile');
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(backup), 'restore');
  doc.transact(() => {
    const map = profileMap(doc);
    map.set('id', restored.id);
    map.set('name', restored.name);
    map.set('color', restored.color);
    map.set('createdAt', restored.createdAt);
    map.set('syncSecret', syncSecret);
  }, 'restore');
  return getProfile(doc)!;
}

export function recoveryUrl(base: string, secret: string): string {
  return `${base.replace(/\/$/, '')}/restore#p=${secret}`;
}

export function parseRecovery(input: string): string | null {
  const text = input.trim();
  // Every key ever made has 24 characters: a shorter one lost its end while being copied.
  const match = /[#?&]p=([0-9A-Za-z]{24,128})/.exec(text) ?? /^([0-9A-Za-z]{24,128})$/.exec(text);
  return match ? match[1]! : null;
}

export function listGroups(doc: Y.Doc): GroupRef[] {
  return [...groupsMap(doc).values()]
    .filter((g) => !!g && typeof g.id === 'string' && typeof g.secret === 'string')
    .sort((a, b) => safeTime(a.joinedAt) - safeTime(b.joinedAt));
}

export function rememberGroup(doc: Y.Doc, ref: GroupRef): void {
  const prev = groupsMap(doc).get(ref.id);
  if (prev && prev.name === ref.name && prev.secret === ref.secret) return;
  groupsMap(doc).set(ref.id, { ...ref, joinedAt: prev?.joinedAt ?? ref.joinedAt });
}

export function forgetGroup(doc: Y.Doc, groupId: string): void {
  groupsMap(doc).delete(groupId);
}

export function getSettings(doc: Y.Doc): StudySettings {
  const map = settingsMap(doc);
  const read = (key: keyof StudySettings) => {
    const value = Number(map.get(key) ?? DEFAULT_SETTINGS[key]);
    return Number.isFinite(value) ? clampSetting(key, value) : DEFAULT_SETTINGS[key];
  };
  return { newPerDay: read('newPerDay'), desiredRetention: read('desiredRetention') };
}

export function clampSetting(key: keyof StudySettings, value: number): number {
  const [min, max] = SETTINGS_LIMITS[key];
  return Math.min(max, Math.max(min, value));
}

export function updateSettings(doc: Y.Doc, patch: Partial<StudySettings>): void {
  const map = settingsMap(doc);
  doc.transact(() => {
    for (const [k, v] of Object.entries(patch)) map.set(k, v);
  });
}

export function recordReview(doc: Y.Doc, key: string, state: ReviewState, log: ReviewLogEntry): void {
  doc.transact(() => {
    reviewsMap(doc).set(key, state);
    reviewLog(doc).push([log]);
  });
}

export interface QueueItem {
  key: string;
  groupId: string;
  card: Card;
  state: ReviewState | undefined;
}

/**
 * Today's queue: everything due (learning first, then reviews by due date) plus up to
 * `newPerDay` new cards, minus new cards already introduced today.
 */
export function buildQueue(
  personal: Y.Doc,
  decks: { groupId: string; cards: Card[] }[],
  now: number,
  dayStart: number,
): QueueItem[] {
  const reviews = reviewsMap(personal);
  const settings = getSettings(personal);
  let introducedToday = 0;
  reviewLog(personal).forEach((l) => {
    if (l.prevState === 0 && l.at >= dayStart) introducedToday++;
  });
  const due: QueueItem[] = [];
  const fresh: QueueItem[] = [];
  for (const deck of decks) {
    for (const card of deck.cards) {
      const key = cardKey(deck.groupId, card.id);
      const state = reviews.get(key);
      const item = { key, groupId: deck.groupId, card, state };
      if (!state || state.reps === 0) fresh.push(item);
      else if (state.dueAt <= now) due.push(item);
    }
  }
  due.sort((a, b) => (a.state!.state === 2 ? 1 : 0) - (b.state!.state === 2 ? 1 : 0) || a.state!.dueAt - b.state!.dueAt);
  fresh.sort((a, b) => a.card.createdAt - b.card.createdAt);
  return [...due, ...fresh.slice(0, Math.max(0, settings.newPerDay - introducedToday))];
}
