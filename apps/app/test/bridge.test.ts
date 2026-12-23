import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createGroupDoc, createNote, noteFragment, notePlainText, noteTitleText, setNoteTitle, setNoteTrashed } from '@halaqa/core';
import { EditorFeed, touchesNote } from '../src/features/useEditorBridge';

function para(text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

describe('editor bridge: only the open note crosses into the WebView', () => {
  it('detects which transactions touch the open note', () => {
    const doc = createGroupDoc();
    const open = createNote(doc, { by: 'a', title: 'Open' });
    const other = createNote(doc, { by: 'a', title: 'Other' });
    const seen: boolean[] = [];
    // (Opening a fragment runs an empty transaction; only real changes count.)
    doc.on('afterTransaction', (tr: Y.Transaction) => tr.changed.size > 0 && seen.push(touchesNote(doc, tr, open)));

    noteFragment(doc, other).insert(0, [para('elsewhere')]);
    setNoteTitle(doc, other, 'Other 2');
    doc.getMap('cards').set('c', { id: 'c' });
    noteFragment(doc, open).insert(0, [para('here')]);
    setNoteTitle(doc, open, 'Open 2');
    setNoteTrashed(doc, open, true);
    expect(seen).toEqual([false, false, false, true, true, true]);
  });

  it('a replica fed by EditorFeed stays complete and correct', () => {
    const native = createGroupDoc();
    const open = createNote(native, { by: 'a', title: 'Open' });
    const other = createNote(native, { by: 'a', title: 'Other' });
    const editor = new Y.Doc({ gc: false });
    // Editor ready: full state once.
    Y.applyUpdate(editor, Y.encodeStateAsUpdate(native));
    const feed = new EditorFeed();
    let sentBytes = 0;
    native.on('update', (u: Uint8Array, origin: unknown, _doc: Y.Doc, tr: Y.Transaction) => {
      if (origin === 'editor') return;
      const send = feed.next(u, touchesNote(native, tr, open));
      if (!send) return;
      sentBytes += send.length;
      Y.applyUpdate(editor, send, 'native');
    });
    editor.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'native') Y.applyUpdate(native, u, 'editor');
    });

    // A classmate types a lot in another note: nothing is sent.
    for (let i = 0; i < 150; i++) noteFragment(native, other).insert(0, [para(`line ${i}`)]);
    expect(sentBytes).toBe(0);
    // Then edits the open note: one update that also carries the skipped history (no gaps).
    noteFragment(native, open).insert(0, [para('from a classmate')]);
    expect(sentBytes).toBeGreaterThan(0);
    // Typing in the editor flows back.
    noteFragment(editor, open).insert(1, [para('typed in the editor')]);
    noteTitleText(editor, open)!.insert(4, '!');

    expect(notePlainText(editor, open)).toBe(notePlainText(native, open));
    expect(notePlainText(native, open)).toBe('from a classmate\ntyped in the editor');
    expect(noteTitleText(native, open)!.toString()).toBe('Open!');
    expect(notePlainText(editor, other)).toBe(notePlainText(native, other));
    // Nothing is stuck waiting for missing structs on either side.
    expect(editor.store.pendingStructs).toBeNull();
    expect(native.store.pendingStructs).toBeNull();
  });

  it('a letter from a classmate stays small, however much the group has deleted', () => {
    const native = createGroupDoc();
    const open = createNote(native, { by: 'a', title: 'Open' });
    noteFragment(native, open).insert(0, [para('text')]);
    const line = (noteFragment(native, open).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    // Scattered deletions, which Yjs can't fold into one range.
    line.insert(0, 'ab'.repeat(500));
    for (let i = 0; i < 500; i++) line.delete(i, 1);
    const feed = new EditorFeed();
    let sent: Uint8Array | null = null;
    native.on('update', (u: Uint8Array, _o: unknown, _d: Y.Doc, tr: Y.Transaction) => {
      sent = feed.next(u, touchesNote(native, tr, open));
    });
    line.insert(0, 'x');
    expect(sent!.length).toBeLessThan(100);
  });
});
