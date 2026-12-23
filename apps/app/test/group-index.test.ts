import { describe, expect, it, vi } from 'vitest';
import { addCard, createGroupDoc, createNote, initGroup, noteFragment, upsertMember } from '@halaqa/core';
import * as Y from 'yjs';
import { GroupIndex } from '../src/data/group-index';

function para(text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

describe('GroupIndex: cached views per channel', () => {
  it('typing in a note only recomputes that note and only wakes preview listeners', () => {
    const doc = createGroupDoc();
    initGroup(doc, { name: 'Bio', by: 'a' });
    const a = createNote(doc, { by: 'a', title: 'A' });
    const b = createNote(doc, { by: 'a', title: 'B' });
    noteFragment(doc, a).insert(0, [para('alpha')]);
    noteFragment(doc, b).insert(0, [para('beta')]);
    const index = new GroupIndex(doc, () => 'fallback');

    const notes = index.notes();
    const cards = index.cards();
    const info = index.info();
    const summaries = index.summaries();
    const onNotes = vi.fn();
    const onCards = vi.fn();
    const onPreviews = vi.fn();
    index.subscribe(['notes'], onNotes);
    index.subscribe(['cards'], onCards);
    index.subscribe(['previews'], onPreviews);

    // Same objects while nothing changed: safe snapshots for useSyncExternalStore.
    expect(index.notes()).toBe(notes);
    expect(index.summaries()).toBe(summaries);

    const text = (noteFragment(doc, a).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    text.insert(5, ' plus');
    expect(onPreviews).toHaveBeenCalledTimes(1);
    expect(onNotes).not.toHaveBeenCalled();
    expect(onCards).not.toHaveBeenCalled();
    expect(index.notes()).toBe(notes);
    expect(index.cards()).toBe(cards);
    expect(index.info()).toBe(info);
    expect(index.preview(a)).toBe('alpha plus');
    expect(index.summaries()).not.toBe(summaries);
    expect(index.summaries().find((n) => n.id === b)?.preview).toBe('beta');

    addCard(doc, { noteId: a, front: 'q', back: 'a', by: 'a' });
    expect(onCards).toHaveBeenCalledTimes(1);
    expect(index.summaries().find((n) => n.id === a)?.cardCount).toBe(1);
  });

  it('member and meta changes have their own channels', () => {
    const doc = createGroupDoc();
    const index = new GroupIndex(doc, () => 'Shared group');
    expect(index.info()).toMatchObject({ name: 'Shared group', loaded: false });
    const onMeta = vi.fn();
    const onMembers = vi.fn();
    index.subscribe(['meta'], onMeta);
    index.subscribe(['members'], onMembers);
    upsertMember(doc, { id: 'x', name: 'X', color: '#123456' });
    expect(onMembers).toHaveBeenCalledTimes(1);
    expect(onMeta).not.toHaveBeenCalled();
    initGroup(doc, { name: 'Chem', by: 'x' });
    expect(onMeta).toHaveBeenCalledTimes(1);
    expect(index.info()).toMatchObject({ name: 'Chem', loaded: true });
    expect(index.members().map((m) => m.id)).toEqual(['x']);
    index.destroy();
  });
});
