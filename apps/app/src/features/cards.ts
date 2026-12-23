import type { SelectionInfo } from '@halaqa/core';

export const BLANK = '____';

/** Longest question worth reading on a card; anything longer is cut around the blank. */
const MAX_QUESTION = 280;

/** Ends of sentences in Latin and Arabic text, with any closing quote or bracket. */
const SENTENCE_END = /[.!?؟…]+["'”’»)\]]*(?=\s|$)/gu;
/** "e.g." or "Dr." doesn't end a sentence. */
const ABBREVIATION = /(?:^|[\s(])(?:\p{L}|e\.g|i\.e|dr|mr|mrs|ms|vs|fig|no|approx|cf)$/iu;

/** The sentence of `text` around the characters [from, to). */
function sentenceAround(text: string, from: number, to: number): { start: number; end: number } {
  let start = 0;
  let end = text.length;
  for (const m of text.matchAll(SENTENCE_END)) {
    if (m[0].startsWith('.') && ABBREVIATION.test(text.slice(0, m.index))) continue;
    const stop = m.index + m[0].length;
    if (stop <= from) start = stop;
    else if (stop >= to) {
      end = stop;
      break;
    }
  }
  while (start < from && /\s/u.test(text[start]!)) start++;
  return { start, end };
}

/** Shorten a long passage to the words around the blank, cutting between words. */
function trimAround(text: string, from: number, to: number): { start: number; end: number } {
  if (text.length <= MAX_QUESTION) return { start: 0, end: text.length };
  const room = Math.max(60, Math.floor((MAX_QUESTION - (to - from)) / 2));
  let start = Math.max(0, from - room);
  let end = Math.min(text.length, to + room);
  if (start > 0) {
    const space = text.indexOf(' ', start);
    start = space >= 0 && space < from ? space + 1 : from;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    end = space > to ? space : to;
  }
  return { start, end };
}

/**
 * Highlight -> card. The highlighted words become the answer and the sentence around them a
 * fill-in-the-blank question, which is usually the card you wanted; both stay editable before
 * saving. The blank goes where the selection actually is, not at the first time the same word
 * appears.
 */
export function draftFromSelection(sel: SelectionInfo): { front: string; back: string } {
  const answer = sel.text.trim();
  const raw = sel.context;
  const nothing = { front: '', back: answer };
  if (!answer || !raw.trim()) return nothing;
  let at = sel.offset ?? -1;
  if (at < 0 || raw.slice(at, at + answer.length) !== answer) at = raw.indexOf(answer);
  if (at < 0) return nothing;
  const s = sentenceAround(raw, at, at + answer.length);
  const sentence = raw.slice(s.start, s.end);
  const from = at - s.start;
  const cut = trimAround(sentence, from, from + answer.length);
  const before = sentence.slice(cut.start, from).trimStart();
  const after = sentence.slice(from + answer.length, cut.end).trimEnd();
  // A whole sentence was selected: the question is the person's to write.
  if (!/[\p{L}\p{N}]/u.test(before + after)) return nothing;
  return { front: `${cut.start > 0 ? '… ' : ''}${before}${BLANK}${after}${cut.end < sentence.length ? ' …' : ''}`, back: answer };
}
