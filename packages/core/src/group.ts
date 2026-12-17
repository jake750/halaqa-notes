import * as Y from 'yjs';
import { randomId } from './ids';
import { applyTextDiff } from './text-diff';

/**
 * One Y.Doc per study group. Layout:
 *   meta      Y.Map   name, emoji, createdAt, createdBy
 *   members   Y.Map   userId -> { name, color, joinedAt }
 *   notes     Y.Map   noteId -> Y.Map { title: Y.Text, createdAt, createdBy, updatedAt, updatedBy, trashed }
 *   note:<id> Y.XmlFragment  rich text body (ProseMirror schema via y-prosemirror)
 *   cards     Y.Map   cardId -> { noteId, front, back, quote, createdBy, createdAt }
 *   versions  Y.Array snapshots for history (see versions.ts)
 * gc is off so old snapshots can always be rebuilt.
 */

export interface NoteMeta {
  id: string;
  title: string;
  createdAt: number;
  createdBy: string;
  updatedAt: number;
  updatedBy: string;
  trashed: boolean;
}

export interface Member {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
}

export interface Card {
  id: string;
  noteId: string;
  front: string;
  back: string;
  quote: string;
  createdBy: string;
  createdAt: number;
}

export function createGroupDoc(): Y.Doc {
  return new Y.Doc({ gc: false });
}

export const noteField = (noteId: string): string => `note:${noteId}`;

export function groupMeta(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('meta');
}

export function groupName(doc: Y.Doc): string {
  const name = groupMeta(doc).get('name');
  return typeof name === 'string' ? name : '';
}

export function initGroup(doc: Y.Doc, opts: { name: string; emoji?: string; by: string; now?: number }): void {
  doc.transact(() => {
    const meta = groupMeta(doc);
    meta.set('name', opts.name);
    meta.set('emoji', opts.emoji ?? '');
    meta.set('createdAt', opts.now ?? Date.now());
    meta.set('createdBy', opts.by);
  });
}

export function renameGroup(doc: Y.Doc, name: string): void {
  groupMeta(doc).set('name', name);
}

// ---------- members ----------

export function membersMap(doc: Y.Doc): Y.Map<Member> {
  return doc.getMap('members');
}

export function upsertMember(doc: Y.Doc, member: Omit<Member, 'joinedAt'> & { joinedAt?: number }): void {
  const map = membersMap(doc);
  const prev = map.get(member.id);
  if (prev && prev.name === member.name && prev.color === member.color) return;
  map.set(member.id, { ...member, joinedAt: prev?.joinedAt ?? member.joinedAt ?? Date.now() });
}

export function listMembers(doc: Y.Doc): Member[] {
  return [...membersMap(doc).values()].sort((a, b) => a.joinedAt - b.joinedAt);
}

// ---------- notes ----------

export function notesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap('notes');
}

export function noteFragment(doc: Y.Doc, noteId: string): Y.XmlFragment {
  return doc.getXmlFragment(noteField(noteId));
}

function readMeta(id: string, map: Y.Map<unknown>): NoteMeta {
  const title = map.get('title');
  return {
    id,
    title: title instanceof Y.Text ? title.toString() : '',
    createdAt: Number(map.get('createdAt') ?? 0),
    createdBy: String(map.get('createdBy') ?? ''),
    updatedAt: Number(map.get('updatedAt') ?? 0),
    updatedBy: String(map.get('updatedBy') ?? ''),
    trashed: map.get('trashed') === true,
  };
}

export function createNote(doc: Y.Doc, opts: { by: string; title?: string; id?: string; now?: number }): string {
  const id = opts.id ?? randomId();
  const now = opts.now ?? Date.now();
  doc.transact(() => {
    const map = new Y.Map<unknown>();
    const title = new Y.Text();
    if (opts.title) title.insert(0, opts.title);
    map.set('title', title);
    map.set('createdAt', now);
    map.set('createdBy', opts.by);
    map.set('updatedAt', now);
    map.set('updatedBy', opts.by);
    map.set('trashed', false);
    notesMap(doc).set(id, map);
  });
  return id;
}

export function getNote(doc: Y.Doc, noteId: string): NoteMeta | null {
  const map = notesMap(doc).get(noteId);
  return map ? readMeta(noteId, map) : null;
}

export function noteTitleText(doc: Y.Doc, noteId: string): Y.Text | null {
  const title = notesMap(doc).get(noteId)?.get('title');
  return title instanceof Y.Text ? title : null;
}

export function listNotes(doc: Y.Doc, opts: { trashed?: boolean } = {}): NoteMeta[] {
  const out: NoteMeta[] = [];
  notesMap(doc).forEach((map, id) => {
    const meta = readMeta(id, map);
    if (meta.trashed === (opts.trashed ?? false)) out.push(meta);
  });
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function setNoteTitle(doc: Y.Doc, noteId: string, title: string): void {
  const text = noteTitleText(doc, noteId);
  if (text) applyTextDiff(text, title);
}

export function touchNote(doc: Y.Doc, noteId: string, by: string, now = Date.now()): void {
  const map = notesMap(doc).get(noteId);
  if (!map) return;
  doc.transact(() => {
    map.set('updatedAt', now);
    map.set('updatedBy', by);
  });
}

export function setNoteTrashed(doc: Y.Doc, noteId: string, trashed: boolean): void {
  notesMap(doc).get(noteId)?.set('trashed', trashed);
}

/** Plain text of a note body, block by block (used for previews, search and word counts). */
export function notePlainText(doc: Y.Doc, noteId: string): string {
  return fragmentText(noteFragment(doc, noteId));
}

export function fragmentText(fragment: Y.XmlFragment | Y.XmlElement): string {
  const blocks: string[] = [];
  const walk = (node: Y.XmlFragment | Y.XmlElement, sink: string[]) => {
    for (const child of node.toArray()) {
      if (child instanceof Y.XmlText) {
        let s = '';
        for (const op of child.toDelta() as { insert: unknown }[]) if (typeof op.insert === 'string') s += op.insert;
        sink.push(s);
      } else if (child instanceof Y.XmlElement) {
        const inner: string[] = [];
        walk(child, inner);
        const joined = inner.join(isInline(child.nodeName) ? '' : '\n');
        sink.push(child.nodeName === 'blockMath' || child.nodeName === 'inlineMath' ? String(child.getAttribute('latex') ?? joined) : joined);
      }
    }
  };
  walk(fragment, blocks);
  return blocks.filter((b) => b.length > 0).join('\n').trim();
}

const isInline = (name: string) => name === 'hardBreak' || name === 'inlineMath';

export function wordCount(text: string): number {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  return words.length;
}

// ---------- cards (shared deck; review state is personal, see personal.ts) ----------

export function cardsMap(doc: Y.Doc): Y.Map<Card> {
  return doc.getMap('cards');
}

export function addCard(
  doc: Y.Doc,
  card: { noteId: string; front: string; back: string; quote?: string; by: string; id?: string; now?: number },
): Card {
  const value: Card = {
    id: card.id ?? randomId(),
    noteId: card.noteId,
    front: card.front.trim(),
    back: card.back.trim(),
    quote: (card.quote ?? '').trim(),
    createdBy: card.by,
    createdAt: card.now ?? Date.now(),
  };
  cardsMap(doc).set(value.id, value);
  return value;
}

export function updateCard(doc: Y.Doc, id: string, patch: Partial<Pick<Card, 'front' | 'back'>>): void {
  const prev = cardsMap(doc).get(id);
  if (prev) cardsMap(doc).set(id, { ...prev, ...patch });
}

export function deleteCard(doc: Y.Doc, id: string): void {
  cardsMap(doc).delete(id);
}

export function listCards(doc: Y.Doc, noteId?: string): Card[] {
  const out = [...cardsMap(doc).values()].filter((c) => !noteId || c.noteId === noteId);
  return out.sort((a, b) => a.createdAt - b.createdAt);
}

/** A note nobody has written anything in: no title, no text, no images, no cards. */
export function isNoteEmpty(doc: Y.Doc, noteId: string): boolean {
  const meta = getNote(doc, noteId);
  if (!meta || meta.title.trim()) return false;
  if (listCards(doc, noteId).length > 0) return false;
  return noteFragment(doc, noteId)
    .toArray()
    .every(
      (node) =>
        node instanceof Y.XmlElement &&
        node.nodeName === 'paragraph' &&
        node.toArray().every((child) => child instanceof Y.XmlText && child.toString().trim() === ''),
    );
}

/**
 * Remove a note for good: its entry, body, cards and saved versions. Only used for
 * notes that were never written in; real notes go to the trash instead.
 */
export function deleteNote(doc: Y.Doc, noteId: string): void {
  doc.transact(() => {
    notesMap(doc).delete(noteId);
    const body = noteFragment(doc, noteId);
    if (body.length > 0) body.delete(0, body.length);
    for (const card of listCards(doc, noteId)) cardsMap(doc).delete(card.id);
    const versions = doc.getArray<{ noteId: string }>('versions');
    for (let i = versions.length - 1; i >= 0; i--) if (versions.get(i).noteId === noteId) versions.delete(i, 1);
  });
}

/** Drop a note this person just created and left empty ("New note" then back). */
export function dropIfEmpty(doc: Y.Doc, noteId: string, by: string): boolean {
  const meta = getNote(doc, noteId);
  if (!meta || meta.createdBy !== by || !isNoteEmpty(doc, noteId)) return false;
  deleteNote(doc, noteId);
  return true;
}
