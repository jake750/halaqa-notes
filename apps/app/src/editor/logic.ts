import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { latexToText } from '@halaqa/core/bridge';

/**
 * Where the caret belongs after someone else changed the text around it. Setting a text
 * field's value throws the caret to the end, which used to happen on every letter a
 * classmate typed in the title.
 */
export function shiftCaret(before: string, after: string, caret: number): number {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (end < shortest - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  // Everything outside [start, length - end) is unchanged.
  if (caret <= start) return caret;
  if (caret >= before.length - end) return caret + after.length - before.length;
  return Math.min(caret, after.length - end);
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LETTER = /\p{L}/u;

/** Direction of the first letter inside a node, or null when it has no letters yet. */
export function nodeDirection(node: Node): 'rtl' | 'ltr' | null {
  if (node.isText) {
    const letter = LETTER.exec(node.text ?? '');
    return letter ? (RTL.test(letter[0]) ? 'rtl' : 'ltr') : null;
  }
  for (let i = 0; i < node.childCount; i++) {
    const dir = nodeDirection(node.child(i));
    if (dir) return dir;
  }
  return null;
}

/**
 * Gives lists, list items and quotes the direction of their text, and empty lines the
 * direction of the interface. `dir="auto"` can't: it doesn't look inside children that have a
 * `dir` of their own, so Arabic lists had their bullets on the left. Only how the note is
 * drawn changes, nothing is written to the shared document.
 */
export function blockDirections(empty: 'rtl' | 'ltr'): Plugin {
  const key = new PluginKey<DecorationSet>('blockDirections');
  const build = (doc: Node) => {
    const found: Decoration[] = [];
    doc.descendants((node, pos) => {
      if (node.isTextblock) {
        if (node.type.name !== 'codeBlock' && !nodeDirection(node)) found.push(Decoration.node(pos, pos + node.nodeSize, { dir: empty }));
        return false;
      }
      if (node.isBlock && !node.isAtom) found.push(Decoration.node(pos, pos + node.nodeSize, { dir: nodeDirection(node) ?? empty }));
      return true;
    });
    return DecorationSet.create(doc, found);
  };
  return new Plugin<DecorationSet>({
    key,
    state: { init: (_, state) => build(state.doc), apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old) },
    props: { decorations: (state) => key.getState(state) },
  });
}

/** Formulas are not text to ProseMirror; without this they vanish from a card made around them. */
const leafText = (node: Node) => (typeof node.attrs.latex === 'string' ? latexToText(node.attrs.latex) : '');

/** The selected words, the block around them, and where they start inside it. */
export function selectionInfo(state: EditorState) {
  const { from, to, empty, $from } = state.selection;
  const block = $from.parent;
  const raw = state.doc.textBetween(from, to, ' ', leafText);
  const text = raw.trim();
  const before = block.textBetween(0, $from.parentOffset, undefined, leafText);
  return {
    text,
    context: block.textBetween(0, block.content.size, undefined, leafText),
    offset: before.length + (raw.length - raw.trimStart().length),
    empty: empty || text.length === 0,
  };
}

/** Pictures live inside the note. A web address would tell a stranger's server who reads the note, and when. */
export function safeImage(src: unknown): string | null {
  return typeof src === 'string' && /^data:image\/[a-z.+-]+[;,]/i.test(src) ? src : null;
}
