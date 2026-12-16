import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createGroupDoc, createNote, listVersions, noteFragment, notePlainText, restoreVersion, saveVersion, versionText } from '../src';
import { paragraph, syncDocs } from './helpers';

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

  it('refuses to snapshot a garbage-collected doc', () => {
    const doc = new Y.Doc();
    expect(() => saveVersion(doc, { noteId: 'x', by: 'a', byName: 'A' })).toThrow(/gc/);
  });
});
