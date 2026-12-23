import type * as Y from 'yjs';
import { notePlainText } from '@halaqa/core';
import { foldText } from '../lib/format';

interface Indexed {
  updatedAt: number;
  readAt: number;
  text: string;
  folded: string;
}

/** `updatedAt` moves at most every few seconds while someone types, so a fresh note is read again. */
const SETTLED_MS = 10_000;

const cache = new WeakMap<Y.Doc, Map<string, Indexed>>();

function bodyOf(doc: Y.Doc, note: { id: string; updatedAt: number }, now: number): Indexed {
  let notes = cache.get(doc);
  if (!notes) cache.set(doc, (notes = new Map()));
  const known = notes.get(note.id);
  if (known && known.updatedAt === note.updatedAt && known.readAt - note.updatedAt > SETTLED_MS) return known;
  const text = notePlainText(doc, note.id);
  const entry = { updatedAt: note.updatedAt, readAt: now, text, folded: foldText(text) };
  notes.set(note.id, entry);
  return entry;
}

/** The words around the first match, so a row shows why it was found. */
export function excerptAround(text: string, words: readonly string[], length = 120): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  // Folding can change the length of a text, so look for the place word by word.
  let at = 0;
  let start = -1;
  for (const token of flat.split(' ')) {
    if (words.some((w) => foldText(token).includes(w))) {
      start = at;
      break;
    }
    at += token.length + 1;
  }
  if (start < 0) return '';
  let from = Math.max(0, start - 40);
  if (from > 0) from = flat.indexOf(' ', from) + 1 || from;
  const end = Math.min(flat.length, from + length);
  return `${from > 0 ? '… ' : ''}${flat.slice(from, end)}${end < flat.length ? '…' : ''}`;
}

/**
 * Notes that contain every word of the query, in the title or anywhere in the text. Title
 * matches come first; the order within each half stays (newest first).
 */
export function searchNotes<N extends { id: string; title: string; updatedAt: number }>(doc: Y.Doc, notes: readonly N[], query: string, now = Date.now()): { note: N; excerpt: string }[] {
  const words = foldText(query).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return notes.map((note) => ({ note, excerpt: '' }));
  const inTitle: { note: N; excerpt: string }[] = [];
  const inText: { note: N; excerpt: string }[] = [];
  for (const note of notes) {
    const title = foldText(note.title);
    if (words.every((w) => title.includes(w))) {
      inTitle.push({ note, excerpt: '' });
      continue;
    }
    const body = bodyOf(doc, note, now);
    if (words.every((w) => title.includes(w) || body.folded.includes(w))) inText.push({ note, excerpt: excerptAround(body.text, words) });
  }
  return [...inTitle, ...inText];
}
