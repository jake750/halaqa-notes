import { AppState } from 'react-native';
import * as Y from 'yjs';
import YProvider from 'y-partyserver/provider';
import { Awareness } from 'y-protocols/awareness';
import {
  authenticateOnConnect,
  checkpointOfflineEdits,
  createGroupDoc,
  createPersonalDoc,
  ensureProfile,
  ensureSyncSecret,
  forgetGroup,
  getSyncSecret,
  recoveryUrl,
  RestoreError,
  restoreProfileFrom,
  getProfile,
  groupName,
  initGroup,
  listCards,
  listGroups,
  listNotes,
  randomSecret,
  rememberGroup,
  removeMember,
  roomIdFor,
  stateVectorCovers,
  fromBase64,
  upsertMember,
  type GroupRef,
  type Invite,
  type Profile,
} from '@halaqa/core';
import { PROFILE, SYNC_HOST, WEB_BASE } from '../lib/config';
import { langOf, STRINGS, type Strings } from '../lib/strings';
import type { DocStore } from './doc-store';
import { keepStorage, openDocStore } from './persistence';
import { GroupIndex } from './group-index';
import { PersonalIndex } from './personal-index';

export type SyncState = 'connecting' | 'synced' | 'offline';

export interface SyncStatus {
  state: SyncState;
  /** This device has edits the server has not confirmed yet (checked against the server's state vector). */
  unsynced: boolean;
  hasSyncedOnce: boolean;
  /** The group reached the server's size cap and is read-only. */
  full: boolean;
}

export interface PresenceUser {
  id: string;
  name: string;
  color: string;
}

export interface PresenceEntry {
  clientId: number;
  user: PresenceUser;
  noteId: string | null;
}

export interface ServerBackup {
  at: number;
  bytes: number;
}

type Listener = () => void;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const ACK_DELAY_MS = 1200;
/** No answer from a socket that says it is open for this long: it is dead (the phone slept or changed network). */
const PROBE_MS = 8_000;
const PROBE_MAX_MS = 4 * 60_000;
/** A note someone is reading checks its connection this often when nothing arrives. */
const HEARTBEAT_MS = 60_000;
/** Opening the app waits this long for its groups; a slow or broken one appears later instead of blocking the rest. */
const BOOT_WAIT_MS = 4_000;
/** Leaving a group waits this long for the server to take the last edits. */
const LEAVE_WAIT_MS = 3_000;

export type AskFailure = 'offline' | 'no-answer' | 'gone';

/** Why the server could not give something we asked for. The UI turns the code into a sentence. */
export class AskError extends Error {
  constructor(readonly code: AskFailure) {
    super(code);
    this.name = 'AskError';
  }
}

/** Awareness comes from other devices: never trust its shape, length or colour. */
export function cleanPresenceUser(raw: unknown, guest = 'Guest'): PresenceUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  if (typeof u.id !== 'string' || u.id.length === 0 || u.id.length > 64) return null;
  const name = typeof u.name === 'string' ? u.name.trim().slice(0, 40) : '';
  const color = typeof u.color === 'string' && HEX_COLOR.test(u.color) ? u.color : '#6B7280';
  return { id: u.id, name: name || guest, color };
}

/** One study group on this device: its doc, local storage, and live connection. */
export class GroupSession {
  readonly doc = createGroupDoc();
  readonly awareness: Awareness;
  readonly store: DocStore;
  readonly index: GroupIndex;
  provider: YProvider | null = null;
  status: SyncStatus = { state: 'connecting', unsynced: false, hasSyncedOnce: false, full: false };
  /** Notes edited while offline; checkpointed before the next merge. */
  private offlineEdited = new Set<string>();
  private statusListeners = new Set<Listener>();
  private presenceListeners = new Set<Listener>();
  private presenceCache: { key: string; value: PresenceEntry[] } = { key: '', value: [] };
  private ackTimer: ReturnType<typeof setTimeout> | null = null;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private probeFailures = 0;
  private closed = false;
  private lastHeard = 0;
  private lastConnect = 0;
  private hiddenPresence: Record<string, unknown> | null = null;
  private waiters: { prefix: string; resolve: (reply: string) => void; reject: (e: Error) => void }[] = [];

  constructor(
    readonly ref: GroupRef,
    private readonly app: AppStore,
  ) {
    this.awareness = new Awareness(this.doc);
    this.store = openDocStore(`group:${ref.id}`, this.doc);
    this.index = new GroupIndex(this.doc, () => this.ref.name || this.app.strings.sharedGroup);
    this.doc.on('afterTransaction', (tr: Y.Transaction) => {
      const origin = tr.origin;
      // Editor updates arrive through applyUpdate (not "local" to Yjs) but are this person's edits.
      const fromServer = this.provider !== null && origin === this.provider;
      const mine = origin === 'editor' || (tr.local && origin !== 'sqlite' && !fromServer);
      if (!mine || tr.changed.size === 0) return;
      if (!this.status.unsynced) this.setStatus({ unsynced: true });
      this.scheduleAck();
    });
    this.awareness.on('change', () => {
      const next = this.computePresence();
      const key = JSON.stringify(next);
      if (key === this.presenceCache.key) return;
      this.presenceCache = { key, value: next };
      this.presenceListeners.forEach((fn) => fn());
    });
  }

  get id(): string {
    return this.ref.id;
  }

  profile(): Profile {
    return this.app.profile;
  }

  /** The editor reports typing here; notes edited offline get a checkpoint before the next merge. */
  markEdited(noteId: string): void {
    if (this.status.state === 'synced' || this.offlineEdited.has(noteId)) return;
    this.offlineEdited.add(noteId);
    this.remember('offlineEdited', [...this.offlineEdited].join());
  }

  /** Facts that must survive the app being closed while offline. Losing one is not worth interrupting anyone. */
  private remember(key: string, value: string): void {
    void this.store.set(key, value).catch((e: unknown) => console.warn('[halaqa] failed to save', key, e));
  }

  async start(): Promise<void> {
    await this.store.whenLoaded;
    if (this.closed) return;
    if (this.doc.getMap('meta').size > 0) this.setStatus({ hasSyncedOnce: true });
    const [unsynced, edited] = await Promise.all([this.store.get('unsynced'), this.store.get('offlineEdited')]).catch(() => [null, null]);
    for (const id of edited ? edited.split(',') : []) this.offlineEdited.add(id);
    if (unsynced) this.setStatus({ unsynced: true });
    this.connect();
  }

  connect(): void {
    if (this.provider || this.closed) return;
    // No secret in the URL: authenticateOnConnect sends it as the first message.
    const provider = new YProvider(SYNC_HOST, this.ref.id, this.doc, {
      party: 'group-room',
      awareness: this.awareness,
      disableBc: true,
      maxBackoffTime: 8000,
      connect: false,
    });
    this.provider = provider;
    this.lastConnect = Date.now();
    this.setStatus({ state: 'connecting' });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'connected') this.checkpointOffline();
    });
    authenticateOnConnect(provider, this.ref.secret);
    provider.on('sync', (synced: boolean) => {
      if (!synced) return;
      this.lastHeard = Date.now();
      this.setStatus({ state: 'synced', hasSyncedOnce: true });
      if (this.status.unsynced) this.probe();
      const name = groupName(this.doc);
      if (name && name !== this.ref.name) this.app.renameRef(this.ref.id, name);
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'disconnected') this.wentOffline();
      else if (status === 'connecting' && this.status.state !== 'offline') this.setStatus({ state: 'connecting' });
    });
    provider.on('connection-error', () => this.wentOffline());
    provider.on('connection-close', () => this.wentOffline());
    provider.on('custom-message', (message: string) => this.onServerMessage(message));
    void provider.connect();
  }

  private wentOffline(): void {
    this.setStatus({ state: 'offline' });
    this.stopProbe();
    // Nobody will answer these any more; say so now instead of after a timeout.
    for (const w of this.waiters.splice(0)) w.reject(new AskError('offline'));
  }

  /** Save a version of every note edited offline, before the server's changes merge in. */
  private checkpointOffline(): void {
    if (this.offlineEdited.size === 0) return;
    const p = this.app.profile;
    checkpointOfflineEdits(this.doc, this.offlineEdited, { by: p.id, byName: p.name });
    this.offlineEdited.clear();
    this.remember('offlineEdited', '');
  }

  private onServerMessage(message: string): void {
    this.lastHeard = Date.now();
    if (message.startsWith('sv:')) {
      this.stopProbe();
      this.probeFailures = 0;
      if (stateVectorCovers(fromBase64(message.slice(3)), Y.encodeStateVector(this.doc))) this.setStatus({ unsynced: false });
    } else if (message === 'full') {
      this.setStatus({ full: true });
    } else {
      const answered = this.waiters.filter((w) => message.startsWith(w.prefix));
      this.waiters = this.waiters.filter((w) => !answered.includes(w));
      for (const w of answered) w.resolve(message.slice(w.prefix.length));
    }
  }

  /** Ask the server for its state vector shortly after local edits stop. */
  private scheduleAck(): void {
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.ackTimer = setTimeout(() => this.requestAck(), ACK_DELAY_MS);
  }

  private requestAck(): void {
    if (this.status.unsynced) this.probe();
  }

  /**
   * Ask the server what it has. The answer clears "unsynced"; no answer means the socket is
   * dead although it still looks open, which nothing else would notice for many minutes.
   * The wait doubles after each failure, so a big upload on a slow line is not cut off forever.
   */
  private probe(): void {
    if (this.status.state !== 'synced' || !this.provider?.wsconnected) return;
    this.provider.sendMessage('sv');
    this.probeTimer ??= setTimeout(
      () => {
        this.probeTimer = null;
        this.probeFailures++;
        this.reconnect();
      },
      Math.min(PROBE_MS * 2 ** this.probeFailures, PROBE_MAX_MS),
    );
  }

  private stopProbe(): void {
    if (this.probeTimer) clearTimeout(this.probeTimer);
    this.probeTimer = null;
  }

  /** The app came back to the front or the network returned: make sure the connection is really alive. */
  wake(): void {
    if (this.status.state === 'synced') this.probe();
    else if (Date.now() - this.lastConnect > 3_000) this.reconnect();
  }

  /** Called every minute: a silent connection under an open note is checked. */
  heartbeat(): void {
    if (this.awareness.getLocalState()?.noteId && Date.now() - this.lastHeard > HEARTBEAT_MS / 2) this.probe();
  }

  /** Resolves true once the server has every edit of this device, false if it can't confirm that in time. */
  flushed(ms: number): Promise<boolean> {
    if (!this.status.unsynced) return Promise.resolve(true);
    if (this.status.state !== 'synced') return Promise.resolve(false);
    return new Promise((resolve) => {
      const finish = () => {
        off();
        clearTimeout(timer);
        resolve(!this.status.unsynced);
      };
      const off = this.subscribeStatus(() => {
        if (!this.status.unsynced || this.status.state !== 'synced') finish();
      });
      const timer = setTimeout(finish, ms);
      this.probe();
    });
  }

  private ask(message: string, prefix: string): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.provider?.wsconnected) return reject(new AskError('offline'));
      const waiter = {
        prefix,
        resolve: (reply: string) => {
          clearTimeout(timer);
          resolve(reply);
        },
        reject: (e: Error) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new AskError('no-answer'));
      }, 10_000);
      this.waiters.push(waiter);
      this.provider.sendMessage(message);
    });
  }

  /** Hourly backups the server keeps of this group (newest first). */
  async listBackups(): Promise<ServerBackup[]> {
    return JSON.parse(await this.ask('backups', 'backups:')) as ServerBackup[];
  }

  async fetchBackup(at: number): Promise<Uint8Array> {
    const reply = await this.ask(`backup:${at}`, `backup:${at}:`);
    if (!reply) throw new AskError('gone');
    return fromBase64(reply);
  }

  /** Force a fresh connection (after the network comes back, or a manual retry). */
  reconnect(): void {
    this.stopProbe();
    for (const w of this.waiters.splice(0)) w.reject(new AskError('offline'));
    this.provider?.destroy();
    this.provider = null;
    this.connect();
  }

  /** The tab is closing or going into the browser's back/forward cache: others should not see a ghost. */
  hidePresence(): void {
    this.hiddenPresence = this.awareness.getLocalState();
    this.awareness.setLocalState(null);
  }

  /** The tab came back from that cache with its page intact. */
  showPresence(): void {
    if (this.hiddenPresence) this.awareness.setLocalState(this.hiddenPresence);
    this.hiddenPresence = null;
  }

  setPresence(state: { noteId?: string | null; cursor?: unknown }): void {
    const profile = this.app.profile;
    const prev = (this.awareness.getLocalState() ?? {}) as Record<string, unknown>;
    this.awareness.setLocalState({
      ...prev,
      user: { id: profile.id, name: profile.name || this.app.strings.guest, color: profile.color },
      ...state,
    });
  }

  private computePresence(): PresenceEntry[] {
    const people = new Map<string, PresenceEntry>();
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID) return;
      const user = cleanPresenceUser((state as { user?: unknown }).user, this.app.strings.guest);
      if (!user || user.id === this.app.profile.id) return;
      const raw = (state as { noteId?: unknown }).noteId;
      const noteId = typeof raw === 'string' ? raw : null;
      // Someone with two tabs or devices is one person: the one with a note open says where they are.
      const seen = people.get(user.id);
      if (!seen || (!seen.noteId && noteId)) people.set(user.id, { clientId, user, noteId });
    });
    return [...people.values()].sort((a, b) => a.user.id.localeCompare(b.user.id));
  }

  /** Who else is here (stable array; changes only when someone joins, leaves or switches note). */
  presence(): PresenceEntry[] {
    return this.presenceCache.value;
  }

  subscribePresence(fn: Listener): () => void {
    this.presenceListeners.add(fn);
    return () => this.presenceListeners.delete(fn);
  }

  private setStatus(patch: Partial<SyncStatus>) {
    const next = { ...this.status, ...patch };
    if (
      next.state === this.status.state &&
      next.unsynced === this.status.unsynced &&
      next.hasSyncedOnce === this.status.hasSyncedOnce &&
      next.full === this.status.full
    )
      return;
    if (next.unsynced !== this.status.unsynced) this.remember('unsynced', next.unsynced ? '1' : '');
    this.status = next;
    this.statusListeners.forEach((fn) => fn());
  }

  subscribeStatus(fn: Listener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  destroy(): void {
    this.closed = true;
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.stopProbe();
    this.provider?.destroy();
    this.provider = null;
    this.index.destroy();
    this.awareness.destroy();
    this.store.destroy();
    this.doc.destroy();
  }
}

/** Everything the app holds in memory. Created once; screens read it through hooks. */
export class AppStore {
  readonly personal = createPersonalDoc();
  readonly personalIndex = new PersonalIndex(this.personal);
  readonly personalStore: DocStore;
  readonly sessions = new Map<string, GroupSession>();
  profile!: Profile;
  ready: Promise<void>;
  /** Set when local storage could not be opened; the app shows it instead of a blank screen. */
  bootError: Error | null = null;
  /** An invite opened before onboarding; welcome joins it once the person has a name. */
  pendingInvite: Invite | null = null;
  /** Immutable list, replaced when a group is opened or left (for useSyncExternalStore). */
  sessionList: readonly GroupSession[] = [];
  private listeners = new Set<Listener>();
  private opening = new Map<string, Promise<GroupSession>>();
  /** Groups being closed: their local copy may be about to be deleted, so opening one again waits. */
  private retiring = new Map<string, Promise<void>>();
  /** Groups in the personal doc last time we looked: one that disappears was left on another device. */
  private remembered = new Set<string>();
  private personalProvider: YProvider | null = null;

  constructor() {
    this.personalStore = openDocStore(`personal`, this.personal);
    this.ready = this.boot().catch((e: unknown) => {
      this.bootError = e instanceof Error ? e : new Error(String(e));
      throw this.bootError;
    });
    // y-partyserver clears presence in an `unload` handler, which Chrome no longer runs.
    // `pagehide` still fires, so a closed tab's cursor leaves at once instead of after 30 s.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', () => this.eachSession((s) => s.hidePresence()));
      window.addEventListener('pageshow', () => this.eachSession((s) => s.showPresence()));
      window.addEventListener('online', () => this.wake());
    }
    AppState.addEventListener('change', (state) => {
      if (state === 'active') this.wake();
    });
    setInterval(() => {
      if (AppState.currentState === 'active') this.eachSession((s) => s.heartbeat());
    }, HEARTBEAT_MS);
  }

  /** Sentences for the parts of the data layer that name things (a guest, a group whose name hasn't arrived). */
  get strings(): Strings {
    return STRINGS[langOf(this.personal.getMap('settings').get('lang'))];
  }

  private eachSession(run: (s: GroupSession) => void): void {
    for (const s of this.sessions.values()) run(s);
  }

  /** Back in front, or back online: reconnect now instead of when the backoff timer gets to it. */
  private wake(): void {
    this.eachSession((s) => s.wake());
    if (this.personalProvider && !this.personalProvider.wsconnected && !this.personalProvider.wsconnecting) this.connectPersonal();
  }

  private async boot() {
    await this.personalStore.whenLoaded;
    this.profile = ensureProfile(this.personal);
    ensureSyncSecret(this.personal, randomSecret);
    this.personal.on('update', () => {
      const next = getProfile(this.personal);
      if (!next) return;
      const changed = next.id !== this.profile.id || next.name !== this.profile.name || next.color !== this.profile.color;
      this.profile = next;
      // Presence only changes when the profile does, not on every review.
      if (changed) for (const s of this.sessions.values()) s.setPresence({});
      this.followGroups();
    });
    const opened = this.followGroups();
    await Promise.race([opened, new Promise((r) => setTimeout(r, BOOT_WAIT_MS))]);
    this.connectPersonal();
  }

  /** Open what the personal doc lists and close what it no longer does (joined or left on another device). */
  private async followGroups(): Promise<void> {
    const refs = listGroups(this.personal);
    const ids = new Set(refs.map((r) => r.id));
    const gone = [...this.remembered].filter((id) => !ids.has(id));
    this.remembered = ids;
    for (const id of gone) void this.retire(id, false);
    const missing = refs.filter((r) => !this.sessions.has(r.id));
    await Promise.all(
      missing.map((ref) => this.open(ref).catch((e: unknown) => console.warn('[halaqa] could not open a group', ref.id, e))),
    );
  }

  /** Back up the personal doc (profile, groups, reviews) to its private room. */
  private connectPersonal(): void {
    this.personalProvider?.destroy();
    const secret = getSyncSecret(this.personal);
    if (!secret) return;
    const provider = new YProvider(SYNC_HOST, roomIdFor(secret), this.personal, { party: 'group-room', disableBc: true, maxBackoffTime: 15000, connect: false });
    authenticateOnConnect(provider, secret);
    void provider.connect();
    this.personalProvider = provider;
  }

  recoveryLink(): string {
    return recoveryUrl(WEB_BASE, getSyncSecret(this.personal) ?? ensureSyncSecret(this.personal, randomSecret));
  }

  /** Open a recovery link on this device: same identity, groups and review schedule. */
  async restoreProfile(secret: string): Promise<Profile> {
    const temp = createPersonalDoc();
    const provider = new YProvider(SYNC_HOST, roomIdFor(secret), temp, { party: 'group-room', disableBc: true, connect: false });
    authenticateOnConnect(provider, secret);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new RestoreError('no-answer')), 15_000);
        provider.on('sync', (ok: boolean) => {
          if (!ok) return;
          clearTimeout(timer);
          resolve();
        });
        void provider.connect();
      });
    } finally {
      provider.destroy();
    }
    const before = this.profile;
    this.profile = restoreProfileFrom(this.personal, temp, secret);
    temp.destroy();
    this.connectPersonal();
    await this.followGroups();
    this.syncMemberships();
    // The identity this device had until now is gone; unless it wrote something, it should not
    // stay behind as a second "me" in the groups that were already here.
    if (before && before.id !== this.profile.id) {
      this.eachSession(({ doc }) => {
        const wrote = [...listNotes(doc), ...listNotes(doc, { trashed: true }), ...listCards(doc)].some((x) => x.createdBy === before.id);
        if (!wrote) removeMember(doc, before.id);
      });
    }
    return this.profile;
  }

  get profileNamespace(): string {
    return PROFILE;
  }

  session(groupId: string): GroupSession | undefined {
    return this.sessions.get(groupId);
  }

  private setSessions() {
    this.sessionList = [...this.sessions.values()];
    this.notify();
  }

  /** One session per group, however many callers ask at once; each gets it when it is usable. */
  private open(ref: GroupRef): Promise<GroupSession> {
    const running = this.opening.get(ref.id);
    if (running) return running;
    const opening = this.openNow(ref);
    this.opening.set(ref.id, opening);
    // A group that failed to open is forgotten here, so the next try starts clean.
    opening.catch(() => this.opening.delete(ref.id));
    return opening;
  }

  private async openNow(ref: GroupRef): Promise<GroupSession> {
    const closing = this.retiring.get(ref.id);
    if (closing) await closing.catch(() => {});
    const session = new GroupSession(ref, this);
    this.sessions.set(ref.id, session);
    session.setPresence({ noteId: null });
    try {
      await session.start();
    } catch (e) {
      this.sessions.delete(ref.id);
      session.destroy();
      throw e;
    }
    // Left while it was still loading.
    if (this.sessions.get(ref.id) !== session) return session;
    if (this.profile.name) upsertMember(session.doc, { id: this.profile.id, name: this.profile.name, color: this.profile.color });
    this.setSessions();
    return session;
  }

  async createGroup(name: string, emoji = ''): Promise<GroupSession> {
    const secret = randomSecret();
    const ref: GroupRef = { id: roomIdFor(secret), secret, name, joinedAt: Date.now() };
    const session = await this.open(ref);
    initGroup(session.doc, { name, emoji, by: this.profile.id });
    upsertMember(session.doc, { id: this.profile.id, name: this.profile.name, color: this.profile.color });
    rememberGroup(this.personal, ref);
    keepStorage();
    return session;
  }

  async joinGroup(secret: string, nameHint: string): Promise<GroupSession> {
    const id = roomIdFor(secret);
    const ref: GroupRef = { id, secret, name: nameHint, joinedAt: Date.now() };
    const session = await this.open(ref);
    if (!listGroups(this.personal).some((g) => g.id === id)) rememberGroup(this.personal, ref);
    keepStorage();
    return session;
  }

  async leaveGroup(groupId: string): Promise<void> {
    this.remembered.delete(groupId);
    forgetGroup(this.personal, groupId);
    await this.retire(groupId, true);
  }

  /**
   * Close a group on this device. `wipe` deletes its local copy whatever happened (the person
   * confirmed it); otherwise the copy goes only when the server has every edit it holds.
   */
  private async retire(groupId: string, wipe: boolean): Promise<void> {
    const session = this.sessions.get(groupId);
    this.opening.delete(groupId);
    if (!session) return;
    this.sessions.delete(groupId);
    this.setSessions();
    const closing = this.shut(session, wipe);
    this.retiring.set(groupId, closing);
    try {
      await closing;
    } finally {
      this.retiring.delete(groupId);
    }
  }

  private async shut(session: GroupSession, wipe: boolean): Promise<void> {
    // Off the member list first, and give the server a moment to hear it along with the last edits.
    removeMember(session.doc, this.profile.id);
    const safe = await session.flushed(LEAVE_WAIT_MS);
    session.provider?.destroy();
    // clear() stops writes and waits for any in-flight save before deleting.
    if (wipe || safe) await session.store.clear();
    session.destroy();
  }

  renameRef(groupId: string, name: string): void {
    const ref = listGroups(this.personal).find((g) => g.id === groupId);
    if (ref) rememberGroup(this.personal, { ...ref, name });
  }

  /** Called when the profile name changes so every group's member list stays current. */
  syncMemberships(): void {
    for (const s of this.sessions.values()) {
      upsertMember(s.doc, { id: this.profile.id, name: this.profile.name, color: this.profile.color });
      s.setPresence({});
    }
  }

  reconnectAll(): void {
    this.eachSession((s) => {
      if (s.status.state !== 'synced') s.reconnect();
    });
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private notify(): void {
    for (const fn of this.listeners) fn();
  }
}

let singleton: AppStore | null = null;
export function getStore(): AppStore {
  if (!singleton) {
    singleton = new AppStore();
    // Handy for debugging and for the two-client browser test.
    if (typeof window !== 'undefined') (window as unknown as { __halaqa?: AppStore }).__halaqa = singleton;
  }
  return singleton;
}

export { Y };
