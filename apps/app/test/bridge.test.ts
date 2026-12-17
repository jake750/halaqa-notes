import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createGroupDoc, createNote, noteFragment, notePlainText, noteTitleText, setNoteTitle, setNoteTrashed } from '@halaqa/core';
import { clocksIn, touchesNote } from '../src/features/useEditorBridge';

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

  it('a replica fed diffs against its own clocks stays complete and correct', () => {
    const native = createGroupDoc();
    const open = createNote(native, { by: 'a', title: 'Open' });
    const other = createNote(native, { by: 'a', title: 'Other' });
    const editor = new Y.Doc({ gc: false });
    // Editor ready: full state once.
    Y.applyUpdate(editor, Y.encodeStateAsUpdate(native));
    let clocks = Y.decodeStateVector(Y.encodeStateVector(native));
    let sentBytes = 0;
    native.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.origin === 'editor' || !touchesNote(native, tr, open)) return;
      const diff = Y.encodeStateAsUpdate(native, Y.encodeStateVector(clocks));
      clocks = Y.decodeStateVector(Y.encodeStateVector(native));
      sentBytes += diff.length;
      Y.applyUpdate(editor, diff, 'native');
    });
    editor.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'native') return;
      Y.applyUpdate(native, u, 'editor');
      for (const [client, clock] of clocksIn(u)) if ((clocks.get(client) ?? 0) < clock) clocks.set(client, clock);
    });

    // A classmate types a lot in another note: nothing is sent.
    for (let i = 0; i < 50; i++) noteFragment(native, other).insert(0, [para(`line ${i}`)]);
    expect(sentBytes).toBe(0);
    // Then edits the open note: one diff that also carries the skipped history (no gaps).
    noteFragment(native, open).insert(0, [para('from a classmate')]);
    expect(sentBytes).toBeGreaterThan(0);
    // Typing in the editor flows back.
    noteFragment(editor, open).insert(1, [para('typed in the editor')]);
    noteTitleText(editor, open)!.insert(4, '!');

    expect(notePlainText(editor, open)).toBe(notePlainText(native, open));
    expect(notePlainText(native, open)).toBe('from a classmate\ntyped in the editor');
    expect(noteTitleText(native, open)!.toString()).toBe('Open!');
    // Nothing is stuck waiting for missing structs on either side.
    expect(editor.store.pendingStructs).toBeNull();
    expect(native.store.pendingStructs).toBeNull();
  });
});
