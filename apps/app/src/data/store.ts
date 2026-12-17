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
  restoreProfileFrom,
  getProfile,
  groupName,
  initGroup,
  listGroups,
  randomSecret,
  rememberGroup,
  roomIdFor,
  stateVectorCovers,
  fromBase64,
  upsertMember,
  type GroupRef,
  type Invite,
  type Profile,
} from '@halaqa/core';
import { PROFILE, SYNC_HOST, WEB_BASE } from '../lib/config';
import type { DocStore } from './doc-store';
import { openDocStore } from './persistence';
import { GroupIndex } from './group-index';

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

/** Awareness comes from other devices: never trust its shape, length or colour. */
export function cleanPresenceUser(raw: unknown): PresenceUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  if (typeof u.id !== 'string' || u.id.length === 0 || u.id.length > 64) return null;
  const name = typeof u.name === 'string' ? u.name.trim().slice(0, 40) : '';
  const color = typeof u.color === 'string' && HEX_COLOR.test(u.color) ? u.color : '#6B7280';
  return { id: u.id, name: name || 'Guest', color };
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
  private backupWaiters = new Map<string, (reply: string) => void>();

  constructor(
    readonly ref: GroupRef,
    private readonly app: AppStore,
  ) {
    this.awareness = new Awareness(this.doc);
    this.store = openDocStore(`group:${ref.id}`, this.doc);
    this.index = new GroupIndex(this.doc, () => this.ref.name);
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
    if (this.status.state !== 'synced') this.offlineEdited.add(noteId);
  }

  async start(): Promise<void> {
    await this.store.whenLoaded;
    if (this.doc.getMap('meta').size > 0) this.setStatus({ hasSyncedOnce: true });
    this.connect();
  }

  connect(): void {
    if (this.provider) return;
    // No secret in the URL: authenticateOnConnect sends it as the first message.
    const provider = new YProvider(SYNC_HOST, this.ref.id, this.doc, {
      party: 'group-room',
      awareness: this.awareness,
      disableBc: true,
      maxBackoffTime: 8000,
      connect: false,
    });
    this.provider = provider;
    this.setStatus({ state: 'connecting' });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'connected') this.checkpointOffline();
    });
    authenticateOnConnect(provider, this.ref.secret);
    provider.on('sync', (synced: boolean) => {
      if (!synced) return;
      this.setStatus({ state: 'synced', hasSyncedOnce: true });
      this.requestAck();
      const name = groupName(this.doc);
      if (name && name !== this.ref.name) this.app.renameRef(this.ref.id, name);
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'disconnected') this.setStatus({ state: 'offline' });
      else if (status === 'connecting' && this.status.state !== 'offline') this.setStatus({ state: 'connecting' });
    });
    provider.on('connection-error', () => this.setStatus({ state: 'offline' }));
    provider.on('connection-close', () => {
      if (this.status.state !== 'offline') this.setStatus({ state: 'offline' });
    });
    provider.on('custom-message', (message: string) => this.onServerMessage(message));
    void provider.connect();
  }

  /** Save a version of every note edited offline, before the server's changes merge in. */
  private checkpointOffline(): void {
    if (this.offlineEdited.size === 0) return;
    const p = this.app.profile;
    checkpointOfflineEdits(this.doc, this.offlineEdited, { by: p.id, byName: p.name });
    this.offlineEdited.clear();
  }

  private onServerMessage(message: string): void {
    if (message.startsWith('sv:')) {
      if (stateVectorCovers(fromBase64(message.slice(3)), Y.encodeStateVector(this.doc))) this.setStatus({ unsynced: false });
    } else if (message === 'full') {
      this.setStatus({ full: true });
    } else {
      for (const [prefix, resolve] of this.backupWaiters) {
        if (message.startsWith(prefix)) {
          this.backupWaiters.delete(prefix);
          resolve(message.slice(prefix.length));
        }
      }
    }
  }

  /** Ask the server for its state vector shortly after local edits stop. */
  private scheduleAck(): void {
    if (this.ackTimer) clearTimeout(this.ackTimer);
    this.ackTimer = setTimeout(() => this.requestAck(), ACK_DELAY_MS);
  }

  private requestAck(): void {
    if (this.status.state === 'synced' && this.status.unsynced && this.provider?.wsconnected) this.provider.sendMessage('sv');
  }

  private ask(message: string, replyPrefix: string): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.provider?.wsconnected) return reject(new Error('offline'));
      const timer = setTimeout(() => {
        this.backupWaiters.delete(replyPrefix);
        reject(new Error('timeout'));
      }, 10_000);
      this.backupWaiters.set(replyPrefix, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      this.provider.sendMessage(message);
    });
  }

  /** Hourly backups the server keeps of this group (newest first). */
  async listBackups(): Promise<ServerBackup[]> {
    return JSON.parse(await this.ask('backups', 'backups:')) as ServerBackup[];
  }

  async fetchBackup(at: number): Promise<Uint8Array> {
    return fromBase64(await this.ask(`backup:${at}`, `backup:${at}:`));
  }

  disconnect(): void {
    this.provider?.destroy();
    this.provider = null;
    this.setStatus({ state: 'offline' });
  }

  /** Force a fresh connection (after the network comes back, or a manual retry). */
  reconnect(): void {
    this.provider?.destroy();
    this.provider = null;
    this.connect();
  }

  setPresence(state: { noteId?: string | null; cursor?: unknown }): void {
    const profile = this.app.profile;
    const prev = (this.awareness.getLocalState() ?? {}) as Record<string, unknown>;
    this.awareness.setLocalState({
      ...prev,
      user: { id: profile.id, name: profile.name || 'Guest', color: profile.color },
      ...state,
    });
  }

  private computePresence(): PresenceEntry[] {
    const out: PresenceEntry[] = [];
    const seen = new Set<string>();
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID) return;
      const user = cleanPresenceUser((state as { user?: unknown }).user);
      if (!user || user.id === this.app.profile.id || seen.has(user.id)) return;
      seen.add(user.id);
      const noteId = (state as { noteId?: unknown }).noteId;
      out.push({ clientId, user, noteId: typeof noteId === 'string' ? noteId : null });
    });
    return out.sort((a, b) => a.user.id.localeCompare(b.user.id));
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
    this.status = next;
    this.statusListeners.forEach((fn) => fn());
  }

  subscribeStatus(fn: Listener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  destroy(): void {
    if (this.ackTimer) clearTimeout(this.ackTimer);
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
      window.addEventListener('pagehide', () => {
        for (const session of this.sessions.values()) session.provider?.awareness.setLocalState(null);
      });
    }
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
      for (const ref of listGroups(this.personal)) if (!this.sessions.has(ref.id)) void this.open(ref);
    });
    await Promise.all(listGroups(this.personal).map((ref) => this.open(ref)));
    this.connectPersonal();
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
        const timer = setTimeout(() => reject(new Error('The backup server did not answer. Check your connection and try again.')), 15_000);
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
    this.profile = restoreProfileFrom(this.personal, temp, secret);
    temp.destroy();
    this.connectPersonal();
    await Promise.all(listGroups(this.personal).map((ref) => this.open(ref)));
    this.syncMemberships();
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

  private async open(ref: GroupRef): Promise<GroupSession> {
    const existing = this.sessions.get(ref.id);
    if (existing) return existing;
    const session = new GroupSession(ref, this);
    this.sessions.set(ref.id, session);
    session.setPresence({ noteId: null });
    await session.start();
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
    return session;
  }

  async joinGroup(secret: string, nameHint: string): Promise<GroupSession> {
    const id = roomIdFor(secret);
    const known = this.sessions.get(id);
    if (known) return known;
    const ref: GroupRef = { id, secret, name: nameHint || 'Shared group', joinedAt: Date.now() };
    const session = await this.open(ref);
    rememberGroup(this.personal, ref);
    return session;
  }

  async leaveGroup(groupId: string): Promise<void> {
    const session = this.sessions.get(groupId);
    forgetGroup(this.personal, groupId);
    if (!session) return;
    this.sessions.delete(groupId);
    this.setSessions();
    // clear() stops writes and waits for any in-flight save before deleting.
    session.provider?.destroy();
    await session.store.clear();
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
    for (const s of this.sessions.values()) if (s.status.state !== 'synced') s.reconnect();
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
