import type { SelectionInfo } from '@halaqa/core';

export const BLANK = '____';

/**
 * Highlight -> card. The highlighted words become the answer and the sentence around
 * them becomes a fill-in-the-blank question, which is usually the card you wanted;
 * both stay editable before saving. The blank goes where the selection actually is,
 * not at the first time the same word appears in the sentence.
 */
export function draftFromSelection(sel: SelectionInfo): { front: string; back: string } {
  const answer = sel.text.trim();
  const raw = sel.context;
  const context = raw.trim();
  if (!answer || !context || context === answer || context.length >= 400) return { front: '', back: answer };
  const lead = raw.length - raw.trimStart().length;
  let at = sel.offset === undefined ? -1 : sel.offset - lead;
  if (at < 0 || context.slice(at, at + answer.length) !== answer) at = context.indexOf(answer);
  if (at < 0) return { front: '', back: answer };
  return { front: `${context.slice(0, at)}${BLANK}${context.slice(at + answer.length)}`, back: answer };
}
