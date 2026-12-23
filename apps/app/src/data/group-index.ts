import * as Y from 'yjs';
import {
  getNote,
  groupMeta,
  listCards,
  listMembers,
  listNotes,
  listVersions,
  notePreview,
  type Card,
  type Member,
  type NoteMeta,
  type Version,
} from '@halaqa/core';

/** What changed in a transaction, by top-level Yjs type. */
export type Channel = 'meta' | 'members' | 'notes' | 'cards' | 'versions' | 'previews';

export interface GroupInfo {
  /** False until the group's own data has reached this device (just joined, not synced yet). */
  loaded: boolean;
  name: string;
  emoji: string;
  createdAt: number;
}

export type VersionInfo = Omit<Version, 'snap'>;

export interface NotePreview extends NoteMeta {
  preview: string;
  cardCount: number;
}

type Listener = () => void;

const PREVIEW_CHARS = 140;
/** While someone types, lists showing previews refresh at most this often. */
const PREVIEW_EVERY_MS = 600;

const rootNames = new WeakMap<Y.AbstractType<unknown>, string>();

function rootName(doc: Y.Doc, type: Y.AbstractType<unknown>): string | null {
  let t = type as Y.AbstractType<unknown>;
  // Walk up to the top-level type; `_item` is null for roots.
  while (t._item) t = t._item.parent as Y.AbstractType<unknown>;
  const known = rootNames.get(t);
  if (known !== undefined) return known;
  for (const [name, root] of doc.share) {
    if (root !== t) continue;
    rootNames.set(t, name);
    return name;
  }
  return null;
}

/**
 * Derived, cached views of one group doc. Each transaction marks only the channels it
 * touched, so typing in a note recomputes that note's preview and nothing else, and
 * components subscribed to other channels don't render at all. Every getter returns the
 * same object until its channel changes (safe for useSyncExternalStore).
 */
export class GroupIndex {
  private listeners = new Map<Channel, Set<Listener>>();
  private cache = new Map<string, unknown>();
  private previewText = new Map<string, string>();
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewsStale = false;
  private live: { cards: Card[]; trashed: string; value: Card[] } | null = null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly fallbackName: () => string,
  ) {
    doc.on('afterTransaction', this.onTransaction);
  }

  private onTransaction = (tr: Y.Transaction) => {
    const dirty = new Set<Channel>();
    for (const type of tr.changed.keys()) {
      const root = rootName(this.doc, type as Y.AbstractType<unknown>);
      if (!root) continue;
      if (root.startsWith('note:')) {
        this.previewText.delete(root.slice(5));
        dirty.add('previews');
      } else if (root === 'meta' || root === 'members' || root === 'notes' || root === 'cards' || root === 'versions') {
        dirty.add(root);
      }
    }
    if (dirty.size === 0) return;
    for (const channel of dirty) this.invalidate(channel);
    for (const channel of dirty) {
      if (channel === 'previews') this.notifyPreviews();
      else this.listeners.get(channel)?.forEach((fn) => fn());
    }
  };

  /** The first keystroke shows at once; the rest of a burst is gathered into one refresh. */
  private notifyPreviews(): void {
    if (this.previewTimer) {
      this.previewsStale = true;
      return;
    }
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      if (!this.previewsStale) return;
      this.previewsStale = false;
      this.notifyPreviews();
    }, PREVIEW_EVERY_MS);
    this.listeners.get('previews')?.forEach((fn) => fn());
  }

  private invalidate(channel: Channel) {
    for (const key of [...this.cache.keys()]) if (key === channel || key.startsWith(`${channel}:`)) this.cache.delete(key);
    // Summaries depend on notes, previews, cards and meta.
    if (channel !== 'members' && channel !== 'versions') this.cache.delete('summaries');
  }

  private cached<T>(key: string, compute: () => T): T {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    const value = compute();
    this.cache.set(key, value);
    return value;
  }

  subscribe(channels: readonly Channel[], fn: Listener): () => void {
    for (const c of channels) {
      let set = this.listeners.get(c);
      if (!set) this.listeners.set(c, (set = new Set()));
      set.add(fn);
    }
    return () => channels.forEach((c) => this.listeners.get(c)?.delete(fn));
  }

  info(): GroupInfo {
    return this.cached('meta', () => {
      const meta = groupMeta(this.doc);
      return {
        loaded: meta.size > 0,
        name: String(meta.get('name') ?? '') || this.fallbackName(),
        emoji: String(meta.get('emoji') ?? ''),
        createdAt: Number(meta.get('createdAt') ?? 0),
      };
    });
  }

  members(): Member[] {
    return this.cached('members', () => listMembers(this.doc));
  }

  notes(trashed = false): NoteMeta[] {
    return this.cached(`notes:${trashed}`, () => listNotes(this.doc, { trashed }));
  }

  note(noteId: string): NoteMeta | null {
    return this.cached(`notes:one:${noteId}`, () => getNote(this.doc, noteId));
  }

  cards(noteId?: string): Card[] {
    return this.cached(`cards:${noteId ?? '*'}`, () => listCards(this.doc, noteId));
  }

  /** Cards to study: a note in the trash takes its cards out of the queue and the counts until it is restored. */
  liveCards(): Card[] {
    const cards = this.cards();
    const trashed = this.notes(true)
      .map((n) => n.id)
      .join();
    const prev = this.live;
    if (prev && prev.cards === cards && prev.trashed === trashed) return prev.value;
    const ids = new Set(trashed ? trashed.split(',') : []);
    const value = ids.size === 0 ? cards : cards.filter((c) => !ids.has(c.noteId));
    this.live = { cards, trashed, value };
    return value;
  }

  versions(noteId: string): VersionInfo[] {
    return this.cached(`versions:${noteId}`, () => listVersions(this.doc, noteId).map(({ snap: _snap, ...rest }) => rest));
  }

  preview(noteId: string): string {
    let text = this.previewText.get(noteId);
    if (text === undefined) {
      text = notePreview(this.doc, noteId, PREVIEW_CHARS);
      this.previewText.set(noteId, text);
    }
    return text;
  }

  /** Live notes with preview and card count, newest first. */
  summaries(): NotePreview[] {
    return this.cached('summaries', () => {
      const counts = new Map<string, number>();
      for (const c of this.cards()) counts.set(c.noteId, (counts.get(c.noteId) ?? 0) + 1);
      return this.notes(false).map((n) => ({ ...n, preview: this.preview(n.id), cardCount: counts.get(n.id) ?? 0 }));
    });
  }

  destroy(): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.doc.off('afterTransaction', this.onTransaction);
    this.listeners.clear();
  }
}
