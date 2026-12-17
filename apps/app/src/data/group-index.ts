import * as Y from 'yjs';
import {
  getNote,
  groupMeta,
  listCards,
  listMembers,
  listNotes,
  listVersions,
  notePlainText,
  type Card,
  type Member,
  type NoteMeta,
  type Version,
} from '@halaqa/core';

/** What changed in a transaction, by top-level Yjs type. */
export type Channel = 'meta' | 'members' | 'notes' | 'cards' | 'versions' | 'previews';

export interface GroupInfo {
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

function rootName(doc: Y.Doc, type: Y.AbstractType<unknown>): string | null {
  let t = type as Y.AbstractType<unknown>;
  // Walk up to the top-level type; `_item` is null for roots.
  while (t._item) t = t._item.parent as Y.AbstractType<unknown>;
  for (const [name, root] of doc.share) if (root === t) return name;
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
    for (const channel of dirty) this.listeners.get(channel)?.forEach((fn) => fn());
  };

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

  versions(noteId: string): VersionInfo[] {
    return this.cached(`versions:${noteId}`, () => listVersions(this.doc, noteId).map(({ snap: _snap, ...rest }) => rest));
  }

  preview(noteId: string): string {
    let text = this.previewText.get(noteId);
    if (text === undefined) {
      const plain = notePlainText(this.doc, noteId).replace(/\s+/g, ' ').trim();
      text = plain.length > PREVIEW_CHARS ? `${plain.slice(0, PREVIEW_CHARS)}…` : plain;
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
    this.doc.off('afterTransaction', this.onTransaction);
    this.listeners.clear();
  }
}
