import * as Y from 'yjs';
import { cardsMap, createGroupDoc, createNote, noteFragment, notesMap, noteTitleText, setNoteTrashed, type Card } from './group';
import { applyTextDiff } from './text-diff';
import { restoreFragment, saveVersion } from './versions';

/** The group as it was in a server backup (a Yjs snapshot of the group doc). */
export function groupAtBackup(doc: Y.Doc, snapshot: Uint8Array): Y.Doc {
  return Y.createDocFromSnapshot(doc, Y.decodeSnapshotV2(snapshot), createGroupDoc());
}

/**
 * Bring a group back to a server backup after someone wiped it: notes that existed then
 * get their title, body (block diff, as in restoreVersion) and trash state back, and
 * deleted or changed cards return. Notes and cards added since stay. Every restored
 * note gets a "Before restore" version first, so the restore can itself be undone.
 */
export function restoreGroupFromBackup(
  doc: Y.Doc,
  snapshot: Uint8Array,
  opts: { by: string; byName: string; now?: number },
): { notes: number; cards: number } {
  const old = groupAtBackup(doc, snapshot);
  let notes = 0;
  let cards = 0;
  const oldNotes = notesMap(old);
  for (const id of oldNotes.keys()) {
    if (notesMap(doc).has(id)) saveVersion(doc, { noteId: id, by: opts.by, byName: opts.byName, label: 'Before restore', now: opts.now, force: true });
  }
  doc.transact(() => {
    oldNotes.forEach((oldMeta, id) => {
      const oldTitle = oldMeta.get('title');
      const title = oldTitle instanceof Y.Text ? oldTitle.toString() : '';
      if (!notesMap(doc).has(id)) createNote(doc, { id, by: opts.by, title, now: Number(oldMeta.get('createdAt') ?? opts.now ?? Date.now()) });
      const titleText = noteTitleText(doc, id);
      if (titleText && titleText.toString() !== title) applyTextDiff(titleText, title);
      setNoteTrashed(doc, id, oldMeta.get('trashed') === true);
      const before = noteFragment(doc, id).toString();
      restoreFragment(noteFragment(doc, id), noteFragment(old, id));
      if (noteFragment(doc, id).toString() !== before || titleText?.toString() !== title) notes++;
    });
    cardsMap(old).forEach((card: Card, id) => {
      const now = cardsMap(doc).get(id);
      if (!now || now.front !== card.front || now.back !== card.back) {
        cardsMap(doc).set(id, { ...card });
        cards++;
      }
    });
  }, 'restore');
  old.destroy();
  return { notes, cards };
}
