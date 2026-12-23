import { latexToText } from './math-text';
import * as Y from 'yjs';
import { colorFor, randomId } from './ids';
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

/** Longest text a name, title or card field may bring onto the screen; the rest is cut, not rejected. */
const MAX_NAME = 80;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Shared data comes from other devices, so readers never trust its shape: one broken or
 * hostile entry must not take down everyone's screens. Dates outside what `Date` can hold
 * (NaN, Infinity, huge numbers) make Intl formatters throw, so they are clamped here.
 */
export function safeTime(value: unknown): number {
  const n = typeof value === 'number' ? value : 0;
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 8.64e15) : 0;
}

const safeText = (value: unknown): string => (typeof value === 'string' ? value : '');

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

/** Rename the group. An empty or unchanged name is ignored, so nothing needless is stored or synced. */
export function renameGroup(doc: Y.Doc, name: string): boolean {
  const next = name.trim().slice(0, MAX_NAME);
  if (!next || next === groupName(doc)) return false;
  groupMeta(doc).set('name', next);
  return true;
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

/** Take someone off the member list (they left the group on this device). Their notes stay. */
export function removeMember(doc: Y.Doc, memberId: string): void {
  if (membersMap(doc).has(memberId)) membersMap(doc).delete(memberId);
}

export function listMembers(doc: Y.Doc): Member[] {
  const out: Member[] = [];
  membersMap(doc).forEach((raw: unknown, id) => {
    if (!raw || typeof raw !== 'object') return;
    const m = raw as Partial<Member>;
    const color = safeText(m.color);
    out.push({
      id,
      name: safeText(m.name).trim().slice(0, MAX_NAME),
      color: HEX_COLOR.test(color) ? color : colorFor(id),
      joinedAt: safeTime(m.joinedAt),
    });
  });
  return out.sort((a, b) => a.joinedAt - b.joinedAt);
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
    createdAt: safeTime(map.get('createdAt')),
    createdBy: safeText(map.get('createdBy')),
    updatedAt: safeTime(map.get('updatedAt')),
    updatedBy: safeText(map.get('updatedBy')),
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
  return map instanceof Y.Map ? readMeta(noteId, map) : null;
}

export function noteTitleText(doc: Y.Doc, noteId: string): Y.Text | null {
  const note = notesMap(doc).get(noteId);
  const title = note instanceof Y.Map ? note.get('title') : null;
  return title instanceof Y.Text ? title : null;
}

export function listNotes(doc: Y.Doc, opts: { trashed?: boolean } = {}): NoteMeta[] {
  const out: NoteMeta[] = [];
  notesMap(doc).forEach((map, id) => {
    if (!(map instanceof Y.Map)) return;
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
  const map = notesMap(doc).get(noteId);
  // With gc off every write is kept forever, so a no-op must not write.
  if (map instanceof Y.Map && (map.get('trashed') === true) !== trashed) map.set('trashed', trashed);
}

/** Plain text of a note body, block by block, with formulas written out (used for search). */
export function notePlainText(doc: Y.Doc, noteId: string): string {
  return fragmentText(noteFragment(doc, noteId), latexToText);
}

/** Text of a body, block by block. `math` says how a formula reads: as raw LaTeX unless told otherwise. */
export function fragmentText(fragment: Y.XmlFragment | Y.XmlElement, math: (latex: string) => string = (latex) => latex): string {
  const read = (node: Y.XmlFragment | Y.XmlElement): string => {
    const parts: string[] = [];
    // Text, line breaks and inline formulas share a line; anything else is a block on its own line.
    let inline = false;
    for (const child of node.toArray()) {
      if (child instanceof Y.XmlText) {
        inline = true;
        parts.push(xmlTextPlain(child));
      } else if (child instanceof Y.XmlElement) {
        const name = child.nodeName;
        if (name === 'hardBreak' || name === 'inlineMath') inline = true;
        if (name === 'hardBreak') parts.push('\n');
        else if (name === 'blockMath' || name === 'inlineMath') parts.push(math(safeText(child.getAttribute('latex'))));
        else parts.push(read(child));
      }
    }
    return inline ? parts.join('') : parts.filter((p) => p.length > 0).join('\n');
  };
  return read(fragment).trim();
}

/** The characters of one text node, without its formatting. */
export function xmlTextPlain(text: Y.XmlText): string {
  let s = '';
  for (const op of text.toDelta() as { insert: unknown }[]) if (typeof op.insert === 'string') s += op.insert;
  return s;
}

/** The first `max` characters of a note on one line, reading only as many blocks as that takes. */
export function notePreview(doc: Y.Doc, noteId: string, max: number): string {
  let out = '';
  for (const block of noteFragment(doc, noteId).toArray()) {
    const text = block instanceof Y.XmlText ? xmlTextPlain(block) : block instanceof Y.XmlElement ? blockText(block) : '';
    out = `${out} ${text}`.replace(/\s+/g, ' ').trim();
    if (out.length > max) break;
  }
  if (out.length <= max) return out;
  // Never cut an emoji in half.
  const end = /[\uD800-\uDBFF]/.test(out[max - 1]!) ? max - 1 : max;
  return `${out.slice(0, end).trimEnd()}…`;
}

function blockText(block: Y.XmlElement): string {
  return block.nodeName === 'blockMath' ? latexToText(safeText(block.getAttribute('latex'))) : fragmentText(block, latexToText);
}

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
  if (!prev) return;
  const front = (patch.front ?? prev.front).trim();
  const back = (patch.back ?? prev.back).trim();
  if (front !== prev.front || back !== prev.back) cardsMap(doc).set(id, { ...prev, front, back });
}

export function deleteCard(doc: Y.Doc, id: string): void {
  cardsMap(doc).delete(id);
}

export function listCards(doc: Y.Doc, noteId?: string): Card[] {
  const out: Card[] = [];
  cardsMap(doc).forEach((raw: unknown, id) => {
    if (!raw || typeof raw !== 'object') return;
    const c = raw as Partial<Card>;
    if (typeof c.noteId !== 'string' || (noteId && c.noteId !== noteId)) return;
    out.push({
      id,
      noteId: c.noteId,
      front: safeText(c.front),
      back: safeText(c.back),
      quote: safeText(c.quote),
      createdBy: safeText(c.createdBy),
      createdAt: safeTime(c.createdAt),
    });
  });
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
    const versions = doc.getArray<{ noteId?: string }>('versions');
    // One read of the whole list: Y.Array.get(i) walks the list again for every index.
    const all = versions.toArray();
    for (let i = all.length - 1; i >= 0; i--) if (all[i]?.noteId === noteId) versions.delete(i, 1);
  });
}
