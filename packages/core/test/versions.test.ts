import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  checkpointOfflineEdits,
  createGroupDoc,
  createNote,
  listVersions,
  noteFragment,
  notePlainText,
  restoreVersion,
  saveVersion,
  versionText,
} from '../src';
import { OfflineClient, paragraph, syncDocs } from './helpers';

describe('version history', () => {
  it('saves snapshots, skips duplicates, shows old text, restores as a mergeable edit', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a', title: 'Cell' });
    const frag = noteFragment(doc, id);
    frag.insert(0, [paragraph('Mitochondria make ATP.')]);
    const v1 = saveVersion(doc, { noteId: id, by: 'a', byName: 'Amal', now: 100 })!;
    expect(v1).not.toBeNull();
    expect(saveVersion(doc, { noteId: id, by: 'a', byName: 'Amal', now: 101 })).toBeNull();

    frag.delete(0, 1);
    frag.insert(0, [paragraph('Totally rewritten.')]);
    saveVersion(doc, { noteId: id, by: 'a', byName: 'Amal', now: 200 });

    expect(listVersions(doc, id).map((v) => v.at)).toEqual([200, 100]);
    expect(versionText(doc, v1)).toBe('Mitochondria make ATP.');
    expect(v1.words).toBe(3);

    // A collaborator is connected while the restore happens.
    const peer = new Y.Doc({ gc: false });
    syncDocs(doc, peer);
    restoreVersion(doc, v1, { by: 'a', byName: 'Amal', now: 300 });
    expect(notePlainText(doc, id)).toBe('Mitochondria make ATP.');
    const latest = listVersions(doc, id)[0]!;
    expect(latest.label).toBe('Before restore');
    expect(versionText(doc, latest)).toBe('Totally rewritten.');

    syncDocs(doc, peer);
    expect(notePlainText(peer, id)).toBe('Mitochondria make ATP.');
  });

  it('a peer that joins later can still rebuild old versions (gc is off everywhere)', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [paragraph('first draft')]);
    const v = saveVersion(doc, { noteId: id, by: 'a', byName: 'A' })!;
    noteFragment(doc, id).delete(0, 1);
    const late = createGroupDoc();
    Y.applyUpdate(late, Y.encodeStateAsUpdate(doc));
    expect(versionText(late, listVersions(late, id).find((x) => x.id === v.id)!)).toBe('first draft');
  });

  describe('restore while a classmate is editing offline', () => {
    /** A and B share a note with three paragraphs; v1 is taken; A then rewrites the middle one. */
    function setup() {
      const a = new OfflineClient(1);
      const b = new OfflineClient(2);
      const id = createNote(a.doc, { by: 'a' });
      noteFragment(a.doc, id).insert(0, [paragraph('Intro stays.'), paragraph('Mitochondria make ATP.'), paragraph('Outro stays.')]);
      const v1 = saveVersion(a.doc, { noteId: id, by: 'a', byName: 'A' })!;
      const mid = noteFragment(a.doc, id).get(1) as Y.XmlElement;
      (mid.get(0) as Y.XmlText).insert(22, ' Wrong claim.');
      a.flushTo(b.doc);
      b.outbox.length = 0;
      a.outbox.length = 0;
      expect(notePlainText(b.doc, id)).toBe('Intro stays.\nMitochondria make ATP. Wrong claim.\nOutro stays.');
      return { a, b, id, v1 };
    }
    const textOf = (doc: Y.Doc, id: string, i: number) => (noteFragment(doc, id).get(i) as Y.XmlElement).get(0) as Y.XmlText;

    it('keeps words typed in an unchanged paragraph', () => {
      const { a, b, id, v1 } = setup();
      textOf(b.doc, id, 0).insert(5, ' (B was here)');
      restoreVersion(a.doc, v1, { by: 'a', byName: 'A' });
      a.flushTo(b.doc);
      b.flushTo(a.doc);
      expect(notePlainText(a.doc, id)).toBe('Intro (B was here) stays.\nMitochondria make ATP.\nOutro stays.');
      expect(notePlainText(b.doc, id)).toBe(notePlainText(a.doc, id));
    });

    it('keeps words typed in the paragraph the restore rewrites', () => {
      const { a, b, id, v1 } = setup();
      textOf(b.doc, id, 1).insert(0, 'NB: ');
      restoreVersion(a.doc, v1, { by: 'a', byName: 'A' });
      a.flushTo(b.doc);
      b.flushTo(a.doc);
      expect(notePlainText(a.doc, id)).toBe('Intro stays.\nNB: Mitochondria make ATP.\nOutro stays.');
      expect(notePlainText(b.doc, id)).toBe(notePlainText(a.doc, id));
    });

    it('keeps a whole paragraph added at the same time', () => {
      const { a, b, id, v1 } = setup();
      noteFragment(b.doc, id).insert(3, [paragraph('New idea from B.')]);
      restoreVersion(a.doc, v1, { by: 'a', byName: 'A' });
      b.flushTo(a.doc);
      a.flushTo(b.doc);
      expect(notePlainText(a.doc, id)).toBe('Intro stays.\nMitochondria make ATP.\nOutro stays.\nNew idea from B.');
      expect(notePlainText(b.doc, id)).toBe(notePlainText(a.doc, id));
    });

    it('keeps formatting that the version had', () => {
      const a = new OfflineClient(1);
      const id = createNote(a.doc, { by: 'a' });
      const p = new Y.XmlElement('paragraph');
      const t = new Y.XmlText();
      p.insert(0, [t]);
      noteFragment(a.doc, id).insert(0, [p]);
      t.insert(0, 'The ', {});
      t.insert(4, 'cell', { bold: true });
      t.insert(8, ' wall.', {});
      const v1 = saveVersion(a.doc, { noteId: id, by: 'a', byName: 'A' })!;
      t.format(4, 4, { bold: null });
      t.insert(10, 'ed');
      restoreVersion(a.doc, v1, { by: 'a', byName: 'A' });
      expect(t.toDelta()).toEqual([{ insert: 'The ' }, { insert: 'cell', attributes: { bold: true } }, { insert: ' wall.' }]);
    });

    it('a paragraph that only exists after the version is removed, but an offline checkpoint keeps its words', () => {
      const a = new OfflineClient(1);
      const b = new OfflineClient(2);
      const id = createNote(a.doc, { by: 'a' });
      noteFragment(a.doc, id).insert(0, [paragraph('Kept.')]);
      const v1 = saveVersion(a.doc, { noteId: id, by: 'a', byName: 'A' })!;
      noteFragment(a.doc, id).insert(1, [paragraph('Added later.')]);
      a.flushTo(b.doc);
      a.outbox.length = 0;
      // B is offline and types inside the paragraph that the restore will remove.
      textOf(b.doc, id, 1).insert(0, 'Important: ');
      restoreVersion(a.doc, v1, { by: 'a', byName: 'A' });
      // Before B merges, the app saves what B wrote offline.
      const [checkpoint] = checkpointOfflineEdits(b.doc, [id], { by: 'b', byName: 'B' });
      a.flushTo(b.doc);
      b.flushTo(a.doc);
      expect(notePlainText(b.doc, id)).toBe('Kept.');
      expect(notePlainText(a.doc, id)).toBe('Kept.');
      const inHistory = listVersions(a.doc, id).find((v) => v.id === checkpoint!.id)!;
      expect(inHistory.label).toBe('Offline edits');
      expect(versionText(a.doc, inHistory)).toBe('Kept.\nImportant: Added later.');
    });
  });

  it('skips duplicates by hash without rebuilding old docs', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [paragraph('same')]);
    const v = saveVersion(doc, { noteId: id, by: 'a', byName: 'A' })!;
    expect(v.hash).toMatch(/^[0-9a-z]+$/);
    expect(saveVersion(doc, { noteId: id, by: 'a', byName: 'A' })).toBeNull();
  });

  it('refuses to snapshot a garbage-collected doc', () => {
    const doc = new Y.Doc();
    expect(() => saveVersion(doc, { noteId: 'x', by: 'a', byName: 'A' })).toThrow(/gc/);
  });
});

describe('server backups', () => {
  it('bring back a wiped group, keeping notes added since', async () => {
    const core = await import('../src');
    const Yjs = await import('yjs');
    const doc = core.createGroupDoc();
    const a = core.createNote(doc, { by: 'me', title: 'Cells' });
    core.noteFragment(doc, a).insert(0, [paragraph('Mitochondria make ATP.'), paragraph('Ribosomes make proteins.')]);
    const card = core.addCard(doc, { noteId: a, front: 'ATP?', back: 'Mitochondria', by: 'me' });
    const backup = Yjs.encodeSnapshotV2(Yjs.snapshot(doc));

    // A member wipes everything, then someone adds a new note.
    core.noteFragment(doc, a).delete(0, 2);
    core.setNoteTitle(doc, a, '');
    core.setNoteTrashed(doc, a, true);
    core.deleteCard(doc, card.id);
    const b = core.createNote(doc, { by: 'other', title: 'New since' });

    const result = core.restoreGroupFromBackup(doc, backup, { by: 'me', byName: 'Me' });
    expect(result).toEqual({ notes: 1, cards: 1 });
    expect(core.notePlainText(doc, a)).toBe('Mitochondria make ATP.\nRibosomes make proteins.');
    expect(core.getNote(doc, a)).toMatchObject({ title: 'Cells', trashed: false });
    expect(core.listCards(doc, a).map((c) => c.front)).toEqual(['ATP?']);
    expect(core.getNote(doc, b)?.title).toBe('New since');
    expect(core.listVersions(doc, a)[0]?.label).toBe('Before restore');
  });
});
