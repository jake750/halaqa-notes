import * as Y from 'yjs';
import YProvider from 'y-partyserver/provider';
import { Awareness } from 'y-protocols/awareness';
import {
  createGroupDoc,
  createPersonalDoc,
  ensureProfile,
  forgetGroup,
  getProfile,
  groupName,
  initGroup,
  listGroups,
  randomSecret,
  rememberGroup,
  roomIdFor,
  upsertMember,
  type GroupRef,
  type Profile,
} from '@halaqa/core';
import { PROFILE, SYNC_HOST } from '../lib/config';
import type { DocStore } from './doc-store';
import { openDocStore } from './persistence';

export type SyncState = 'connecting' | 'synced' | 'offline';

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

type Listener = () => void;

/** One study group on this device: its doc, local storage, and live connection. */
export class GroupSession {
  readonly doc = createGroupDoc();
  readonly awareness: Awareness;
  readonly store: DocStore;
  provider: YProvider | null = null;
  sync: SyncState = 'connecting';
  /** Local changes made while the connection was down (reset once the server has them). */
  pendingOffline = 0;
  hasSyncedOnce = false;
  private listeners = new Set<Listener>();

  constructor(
    readonly ref: GroupRef,
    private readonly app: AppStore,
  ) {
    this.awareness = new Awareness(this.doc);
    this.store = openDocStore(`group:${ref.id}`, this.doc);
    this.doc.on('update', (_u: Uint8Array, origin: unknown) => {
      const local = origin !== this.provider && origin !== 'sqlite' && !(origin && typeof origin === 'object' && 'whenSynced' in origin);
      if (local && this.sync !== 'synced') {
        this.pendingOffline++;
        this.emit();
      }
    });
    this.awareness.on('change', () => this.emit());
  }

  get id(): string {
    return this.ref.id;
  }

  async start(): Promise<void> {
    await this.store.whenLoaded;
    if (this.doc.getMap('meta').size > 0) this.hasSyncedOnce = true;
    this.connect();
  }

  connect(): void {
    if (this.provider) return;
    const provider = new YProvider(SYNC_HOST, this.ref.id, this.doc, {
      party: 'group-room',
      params: { key: this.ref.secret },
      awareness: this.awareness,
      disableBc: true,
      maxBackoffTime: 8000,
    });
    this.provider = provider;
    this.setSync('connecting');
    provider.on('sync', (synced: boolean) => {
      if (synced) {
        this.hasSyncedOnce = true;
        this.pendingOffline = 0;
        this.setSync('synced');
        const name = groupName(this.doc);
        if (name && name !== this.ref.name) this.app.renameRef(this.ref.id, name);
      }
    });
    provider.on('status', ({ status }: { status: string }) => {
      if (status === 'disconnected') this.setSync('offline');
      else if (status === 'connecting' && this.sync !== 'offline') this.setSync('connecting');
    });
    provider.on('connection-error', () => this.setSync('offline'));
    provider.on('connection-close', () => {
      if (this.sync !== 'offline') this.setSync('offline');
    });
  }

  disconnect(): void {
    this.provider?.destroy();
    this.provider = null;
    this.setSync('offline');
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

  presence(): PresenceEntry[] {
    const out: PresenceEntry[] = [];
    const seen = new Set<string>();
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID) return;
      const user = (state as { user?: PresenceUser }).user;
      if (!user?.id || user.id === this.app.profile.id || seen.has(user.id)) return;
      seen.add(user.id);
      out.push({ clientId, user, noteId: ((state as { noteId?: string | null }).noteId ?? null) as string | null });
    });
    return out;
  }

  private setSync(state: SyncState) {
    if (this.sync === state) return;
    this.sync = state;
    this.emit();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
    this.app.notify();
  }

  destroy(): void {
    this.provider?.destroy();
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
  private listeners = new Set<Listener>();
  version = 0;

  constructor() {
    this.personalStore = openDocStore(`personal`, this.personal);
    this.ready = this.boot();
    this.personal.on('update', () => this.notify());
  }

  private async boot() {
    await this.personalStore.whenLoaded;
    this.profile = ensureProfile(this.personal);
    this.personal.on('update', () => {
      this.profile = getProfile(this.personal) ?? this.profile;
      for (const s of this.sessions.values()) s.setPresence({});
    });
    await Promise.all(listGroups(this.personal).map((ref) => this.open(ref)));
  }

  get profileNamespace(): string {
    return PROFILE;
  }

  session(groupId: string): GroupSession | undefined {
    return this.sessions.get(groupId);
  }

  private async open(ref: GroupRef): Promise<GroupSession> {
    const existing = this.sessions.get(ref.id);
    if (existing) return existing;
    const session = new GroupSession(ref, this);
    this.sessions.set(ref.id, session);
    session.setPresence({ noteId: null });
    await session.start();
    if (this.profile.name) upsertMember(session.doc, { id: this.profile.id, name: this.profile.name, color: this.profile.color });
    this.notify();
    return session;
  }

  async createGroup(name: string, emoji = ''): Promise<GroupSession> {
    const secret = randomSecret();
    const ref: GroupRef = { id: roomIdFor(secret), secret, name, joinedAt: Date.now() };
    rememberGroup(this.personal, ref);
    const session = await this.open(ref);
    initGroup(session.doc, { name, emoji, by: this.profile.id });
    upsertMember(session.doc, { id: this.profile.id, name: this.profile.name, color: this.profile.color });
    return session;
  }

  async joinGroup(secret: string, nameHint: string): Promise<GroupSession> {
    const id = roomIdFor(secret);
    const known = this.sessions.get(id);
    if (known) return known;
    const ref: GroupRef = { id, secret, name: nameHint || 'Shared group', joinedAt: Date.now() };
    rememberGroup(this.personal, ref);
    return this.open(ref);
  }

  async leaveGroup(groupId: string): Promise<void> {
    const session = this.sessions.get(groupId);
    forgetGroup(this.personal, groupId);
    if (!session) return;
    this.sessions.delete(groupId);
    await session.store.clear();
    session.destroy();
    this.notify();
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
    for (const s of this.sessions.values()) if (s.sync !== 'synced') s.reconnect();
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  notify(): void {
    this.version++;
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
