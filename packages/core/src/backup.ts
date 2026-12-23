import * as Y from 'yjs';
import { cardsMap, createGroupDoc, createNote, noteFragment, notesMap, noteTitleText, safeTime, setNoteTrashed, type Card } from './group';
import { applyTextDiff } from './text-diff';
import { restoreFragment, saveVersion, versionsArray } from './versions';

/** The group as it was in a server backup (a Yjs snapshot of the group doc). */
export function groupAtBackup(doc: Y.Doc, snapshot: Uint8Array): Y.Doc {
  return Y.createDocFromSnapshot(doc, Y.decodeSnapshotV2(snapshot), createGroupDoc());
}

/** What restoring a backup would change, counted without touching the group (shown before confirming). */
export function backupChanges(doc: Y.Doc, snapshot: Uint8Array): { notes: number; cards: number } {
  const old = groupAtBackup(doc, snapshot);
  const plan = planRestore(doc, old);
  const out = { notes: plan.notes.length, cards: plan.cards.length };
  old.destroy();
  return out;
}

interface RestorePlan {
  notes: { id: string; meta: Y.Map<unknown>; title: string; exists: boolean; bodyDiffers: boolean }[];
  cards: Card[];
}

function planRestore(doc: Y.Doc, old: Y.Doc): RestorePlan {
  const plan: RestorePlan = { notes: [], cards: [] };
  notesMap(old).forEach((meta, id) => {
    if (!(meta instanceof Y.Map)) return;
    const oldTitle = meta.get('title');
    const title = oldTitle instanceof Y.Text ? oldTitle.toString() : '';
    const now = notesMap(doc).get(id);
    const exists = now instanceof Y.Map;
    const bodyDiffers = noteFragment(doc, id).toString() !== noteFragment(old, id).toString();
    const same =
      exists && !bodyDiffers && (noteTitleText(doc, id)?.toString() ?? '') === title && (now.get('trashed') === true) === (meta.get('trashed') === true);
    if (!same) plan.notes.push({ id, meta, title, exists, bodyDiffers });
  });
  cardsMap(old).forEach((card, id) => {
    if (!card || typeof card !== 'object') return;
    const now = cardsMap(doc).get(id);
    if (!now || now.front !== card.front || now.back !== card.back) plan.cards.push({ ...card, id });
  });
  return plan;
}

/**
 * Bring a group back to a server backup after someone wiped it: notes that existed then
 * get their title, body (block diff, as in restoreVersion), author, dates and trash state
 * back, notes that were deleted for good also get their saved versions back, and deleted
 * or changed cards return. Notes and cards added since stay, and so does anything that is
 * already as it was. Every note whose text changes gets a "Before restore" version first,
 * so the restore can itself be undone.
 */
export function restoreGroupFromBackup(
  doc: Y.Doc,
  snapshot: Uint8Array,
  opts: { by: string; byName: string; now?: number },
): { notes: number; cards: number } {
  const old = groupAtBackup(doc, snapshot);
  const plan = planRestore(doc, old);
  for (const note of plan.notes) {
    if (note.exists && note.bodyDiffers) {
      saveVersion(doc, { noteId: note.id, by: opts.by, byName: opts.byName, label: 'Before restore', now: opts.now, force: true });
    }
  }
  const revived = new Set(plan.notes.filter((n) => !n.exists).map((n) => n.id));
  doc.transact(() => {
    for (const { id, meta, title, exists, bodyDiffers } of plan.notes) {
      if (!exists) {
        createNote(doc, { id, by: String(meta.get('createdBy') ?? opts.by), title, now: safeTime(meta.get('createdAt')) || (opts.now ?? Date.now()) });
        const map = notesMap(doc).get(id)!;
        map.set('updatedAt', safeTime(meta.get('updatedAt')));
        map.set('updatedBy', String(meta.get('updatedBy') ?? ''));
      }
      const titleText = noteTitleText(doc, id);
      if (titleText && titleText.toString() !== title) applyTextDiff(titleText, title);
      setNoteTrashed(doc, id, meta.get('trashed') === true);
      if (bodyDiffers) restoreFragment(noteFragment(doc, id), noteFragment(old, id));
    }
    if (revived.size > 0) {
      const known = new Set(versionsArray(doc).map((v) => v?.id));
      const lost = versionsArray(old)
        .toArray()
        .filter((v) => v && revived.has(v.noteId) && !known.has(v.id));
      if (lost.length > 0) versionsArray(doc).push(lost.map((v) => ({ ...v })));
    }
    for (const card of plan.cards) cardsMap(doc).set(card.id, card);
  }, 'restore');
  old.destroy();
  return { notes: plan.notes.length, cards: plan.cards.length };
}
