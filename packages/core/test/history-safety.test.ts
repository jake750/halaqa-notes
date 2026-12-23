import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  backupChanges,
  createGroupDoc,
  createNote,
  deleteNote,
  dropIfEmpty,
  getNote,
  listNotes,
  listVersions,
  noteFragment,
  notePlainText,
  restoreGroupFromBackup,
  restoreVersion,
  saveVersion,
  setNoteTitle,
  versionText,
  versionsArray,
} from '../src';
import { paragraph } from './helpers';

const me = { by: 'me', byName: 'Me' };

function withAttrs(name: string, attrs: Record<string, unknown>, children: Y.XmlElement[] = []) {
  const el = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v as string);
  if (children.length > 0) el.insert(0, children);
  return el;
}

describe('a note that was written in and then emptied', () => {
  it('goes to the trash with its history, never away for good', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    noteFragment(doc, id).insert(0, [paragraph('An hour of notes.')]);
    const saved = saveVersion(doc, { noteId: id, ...me })!;
    noteFragment(doc, id).delete(0, 1);

    expect(dropIfEmpty(doc, id, 'me')).toBe('trashed');
    expect(listNotes(doc, { trashed: true }).map((n) => n.id)).toEqual([id]);
    expect(versionText(doc, listVersions(doc, id).find((v) => v.id === saved.id)!)).toBe('An hour of notes.');
    // Already in the trash: nothing more to do.
    expect(dropIfEmpty(doc, id, 'me')).toBe(false);
  });

  it('counts a saved picture as content even though it has no words', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    noteFragment(doc, id).insert(0, [withAttrs('image', { src: 'data:image/png;base64,AA==' })]);
    expect(saveVersion(doc, { noteId: id, ...me })!.words).toBe(0);
    noteFragment(doc, id).delete(0, 1);
    expect(dropIfEmpty(doc, id, 'me')).toBe('trashed');
  });
});

describe('what counts as a change', () => {
  it('ticking a task, formatting and pictures are saved as new versions', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    const item = withAttrs('taskItem', { checked: false }, [paragraph('Read chapter 4')]);
    noteFragment(doc, id).insert(0, [withAttrs('taskList', {}, [item])]);
    expect(saveVersion(doc, { noteId: id, ...me })).not.toBeNull();
    expect(saveVersion(doc, { noteId: id, ...me })).toBeNull();

    item.setAttribute('checked', true as unknown as string);
    expect(saveVersion(doc, { noteId: id, ...me })).not.toBeNull();
    ((item.get(0) as Y.XmlElement).get(0) as Y.XmlText).format(0, 4, { bold: true });
    expect(saveVersion(doc, { noteId: id, ...me })).not.toBeNull();
    noteFragment(doc, id).insert(1, [withAttrs('image', { src: 'data:image/png;base64,AA==' })]);
    expect(saveVersion(doc, { noteId: id, ...me })).not.toBeNull();
    expect(saveVersion(doc, { noteId: id, ...me })).toBeNull();
  });

  it('versions written by app 1.1.1 (no structure hash) still compare by their text hash', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Energy '), withAttrs('inlineMath', { latex: 'E' }), new Y.XmlText(' here')]);
    noteFragment(doc, id).insert(0, [p]);
    const { sig, ...old } = saveVersion(doc, { noteId: id, ...me })!;
    expect(sig).toMatch(/^[0-9a-z]+$/);
    // The hash 1.1.1 computes for this note: each part of the line on a line of its own.
    expect(old.hash).toBe('6owy3m1azgwc9');
    versionsArray(doc).delete(0, 1);
    versionsArray(doc).push([old]);
    expect(saveVersion(doc, { noteId: id, ...me })).toBeNull();
  });
});

describe('restoring', () => {
  it('a version identical to the note changes nothing and adds no version', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    noteFragment(doc, id).insert(0, [paragraph('same')]);
    const v = saveVersion(doc, { noteId: id, ...me })!;
    expect(restoreVersion(doc, v, me)).toBe(false);
    expect(listVersions(doc, id)).toHaveLength(1);
    noteFragment(doc, id).insert(1, [paragraph('more')]);
    expect(restoreVersion(doc, v, me)).toBe(true);
    expect(listVersions(doc, id)).toHaveLength(2);
  });

  it('finds the changed block in the middle of a long note and leaves the rest alone', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'me' });
    const body = noteFragment(doc, id);
    body.insert(
      0,
      Array.from({ length: 1500 }, (_, i) => paragraph(`line ${i}`)),
    );
    const v = saveVersion(doc, { noteId: id, ...me })!;
    const before = body.toArray();
    body.delete(700, 3);
    body.insert(700, [paragraph('changed')]);
    const started = performance.now();
    restoreVersion(doc, v, me);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(notePlainText(doc, id).split('\n')).toHaveLength(1500);
    // Same objects, not copies: a classmate typing in them keeps every word.
    expect(body.get(0)).toBe(before[0]);
    expect(body.get(1499)).toBe(before[1499]);
  });
});

describe('server backups', () => {
  it('bring a deleted note back with its author, dates and saved versions', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'amal', title: 'Cells', now: 1000 });
    noteFragment(doc, id).insert(0, [paragraph('draft')]);
    const v = saveVersion(doc, { noteId: id, by: 'amal', byName: 'Amal', now: 1500 })!;
    const backup = Y.encodeSnapshotV2(Y.snapshot(doc));
    deleteNote(doc, id);
    expect(listVersions(doc, id)).toEqual([]);

    expect(backupChanges(doc, backup)).toEqual({ notes: 1, cards: 0 });
    expect(getNote(doc, id)).toBeNull();
    expect(restoreGroupFromBackup(doc, backup, me)).toEqual({ notes: 1, cards: 0 });
    expect(getNote(doc, id)).toMatchObject({ title: 'Cells', createdBy: 'amal', createdAt: 1000, updatedAt: 1000 });
    const [back] = listVersions(doc, id);
    expect(back).toMatchObject({ id: v.id, byName: 'Amal' });
    expect(versionText(doc, back!)).toBe('draft');
  });

  it('touch only what differs, and count a changed title', () => {
    const doc = createGroupDoc();
    const same = createNote(doc, { by: 'me', title: 'Same' });
    noteFragment(doc, same).insert(0, [paragraph('untouched')]);
    const renamed = createNote(doc, { by: 'me', title: 'Before' });
    addCard(doc, { noteId: same, front: 'q', back: 'a', by: 'me' });
    const backup = Y.encodeSnapshotV2(Y.snapshot(doc));
    setNoteTitle(doc, renamed, 'After');

    expect(restoreGroupFromBackup(doc, backup, me)).toEqual({ notes: 1, cards: 0 });
    expect(getNote(doc, renamed)!.title).toBe('Before');
    expect(versionsArray(doc).length).toBe(0);
    // Nothing left to do: no writes at all.
    let updates = 0;
    doc.on('update', () => updates++);
    expect(restoreGroupFromBackup(doc, backup, me)).toEqual({ notes: 0, cards: 0 });
    expect(updates).toBe(0);
  });
});
