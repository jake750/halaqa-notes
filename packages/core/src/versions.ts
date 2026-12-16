import * as Y from 'yjs';
import { fragmentText, noteFragment, wordCount } from './group';
import { randomId } from './ids';

export interface Version {
  id: string;
  noteId: string;
  at: number;
  by: string;
  byName: string;
  label: string;
  words: number;
  /** Y.encodeSnapshotV2 of the whole group doc at that moment (tiny: state vector + delete set). */
  snap: Uint8Array;
}

export function versionsArray(doc: Y.Doc): Y.Array<Version> {
  return doc.getArray('versions');
}

export function listVersions(doc: Y.Doc, noteId: string): Version[] {
  return versionsArray(doc)
    .toArray()
    .filter((v) => v.noteId === noteId)
    .sort((a, b) => b.at - a.at);
}

function assertNoGc(doc: Y.Doc) {
  if (doc.gc) throw new Error('Version history needs a Y.Doc created with { gc: false }');
}

/** Build a read-only copy of the doc as it was when the version was taken. */
export function docAtVersion(doc: Y.Doc, version: Pick<Version, 'snap'>): Y.Doc {
  assertNoGc(doc);
  return Y.createDocFromSnapshot(doc, Y.decodeSnapshotV2(version.snap), new Y.Doc({ gc: false }));
}

export function versionText(doc: Y.Doc, version: Version): string {
  return fragmentText(noteFragment(docAtVersion(doc, version), version.noteId));
}

/**
 * Record the current state of a note. Returns null when nothing changed since the
 * last version of that note, so automatic checkpoints never pile up duplicates.
 */
export function saveVersion(
  doc: Y.Doc,
  opts: { noteId: string; by: string; byName: string; label?: string; now?: number; force?: boolean },
): Version | null {
  assertNoGc(doc);
  const text = fragmentText(noteFragment(doc, opts.noteId));
  const last = listVersions(doc, opts.noteId)[0];
  if (!opts.force && last && versionText(doc, last) === text) return null;
  const version: Version = {
    id: randomId(),
    noteId: opts.noteId,
    at: opts.now ?? Date.now(),
    by: opts.by,
    byName: opts.byName,
    label: opts.label ?? '',
    words: wordCount(text),
    snap: Y.encodeSnapshotV2(Y.snapshot(doc)),
  };
  versionsArray(doc).push([version]);
  return version;
}

/**
 * Restore = write the old content as new edits. Nothing is rewound, so the restore
 * itself syncs and merges like any other change, and it can be undone by restoring
 * the "Before restore" checkpoint that is saved first.
 */
export function restoreVersion(doc: Y.Doc, version: Version, opts: { by: string; byName: string; now?: number }): void {
  const old = noteFragment(docAtVersion(doc, version), version.noteId);
  saveVersion(doc, { noteId: version.noteId, by: opts.by, byName: opts.byName, label: 'Before restore', now: opts.now, force: true });
  doc.transact(() => {
    const current = noteFragment(doc, version.noteId);
    if (current.length > 0) current.delete(0, current.length);
    const clones = old.toArray().map((node) => node.clone()) as (Y.XmlElement | Y.XmlText)[];
    current.insert(0, clones);
  }, 'restore');
}
