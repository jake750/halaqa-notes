import { describe, expect, it } from 'vitest';
import { Schema, type Node } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { Decoration, DecorationSet } from '@tiptap/pm/view';
import { blockDirections, nodeDirection, safeImage, selectionInfo, shiftCaret } from '../src/editor/logic';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    bulletList: { group: 'block', content: 'listItem+', toDOM: () => ['ul', 0] },
    listItem: { content: 'block+', toDOM: () => ['li', 0] },
    text: { group: 'inline' },
    inlineMath: { group: 'inline', inline: true, atom: true, attrs: { latex: { default: '' } }, toDOM: () => ['span'] },
  },
});
const p = (...content: (string | Node)[]) =>
  schema.node(
    'paragraph',
    null,
    content.filter((x) => x !== '').map((x) => (typeof x === 'string' ? schema.text(x) : x)),
  );
const li = (...blocks: Node[]) => schema.node('listItem', null, blocks);
const ul = (...items: Node[]) => schema.node('bulletList', null, items);
const math = (latex: string) => schema.node('inlineMath', { latex });

describe('caret in the title while others type', () => {
  it('stays on its letter', () => {
    expect(shiftCaret('Biology', 'Cell Biology', 3)).toBe(8);
    expect(shiftCaret('Biology', 'Biology notes', 3)).toBe(3);
    expect(shiftCaret('Biology', 'Biology notes', 7)).toBe(7);
    expect(shiftCaret('Cell biology', 'biology', 9)).toBe(4);
  });
  it('stays inside the text when its own letter was deleted', () => {
    expect(shiftCaret('abcdef', 'af', 3)).toBe(1);
    expect(shiftCaret('abc', '', 2)).toBe(0);
  });
});

describe('direction of blocks', () => {
  const directions = (doc: Node, empty: 'rtl' | 'ltr' = 'ltr') => {
    const plugin = blockDirections(empty);
    const state = EditorState.create({ doc, plugins: [plugin] });
    const set = plugin.props.decorations!.call(plugin, state) as DecorationSet;
    return set.find().map((d: Decoration) => [d.from, (d as unknown as { type: { attrs: { dir: string } } }).type.attrs.dir]);
  };
  it('skips digits and signs and reads the first letter', () => {
    expect(nodeDirection(p('1. (الخلية) cell'))).toBe('rtl');
    expect(nodeDirection(p('3 cells'))).toBe('ltr');
    expect(nodeDirection(p('123'))).toBeNull();
  });
  it('gives a list and each item the direction of its own text', () => {
    // ul at 0, first item at 1, second after it.
    expect(directions(schema.node('doc', null, [ul(li(p('قائمة')), li(p('list')))]))).toEqual([
      [0, 'rtl'],
      [1, 'rtl'],
      [10, 'ltr'],
    ]);
  });
  it('lets empty lines follow the interface', () => {
    expect(directions(schema.node('doc', null, [p('')]), 'rtl')).toEqual([[0, 'rtl']]);
    expect(directions(schema.node('doc', null, [p('text')]), 'rtl')).toEqual([]);
  });
});

describe('selection for a card', () => {
  const info = (doc: Node, from: number, to: number) => {
    const state = EditorState.create({ doc });
    return selectionInfo(state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to))));
  };
  it('knows which of two equal words was picked', () => {
    const doc = schema.node('doc', null, [p('ATP and ATP')]);
    expect(info(doc, 9, 12)).toEqual({ text: 'ATP', context: 'ATP and ATP', offset: 8, empty: false });
  });
  it('writes formulas out instead of dropping them', () => {
    const doc = schema.node('doc', null, [p('Water is ', math('\\mathrm{H_2O}'), ' here')]);
    expect(info(doc, 1, 11)).toMatchObject({ text: 'Water is H₂O', context: 'Water is H₂O here', offset: 0 });
    expect(info(doc, 12, 16)).toMatchObject({ text: 'here', offset: 13 });
  });
  it('is empty when only spaces are selected', () => {
    expect(info(schema.node('doc', null, [p('a  b')]), 2, 4).empty).toBe(true);
  });
});

describe('pictures', () => {
  it('shows only pictures stored in the note', () => {
    expect(safeImage('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(safeImage('https://example.com/pixel.gif')).toBeNull();
    expect(safeImage('data:text/html,<script>')).toBeNull();
    expect(safeImage(null)).toBeNull();
  });
});
