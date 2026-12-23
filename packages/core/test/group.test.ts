import { describe, expect, it } from 'vitest';
import { paragraph } from './helpers';

describe('empty notes and the trash', () => {
  it('drops a note its author left empty, but never a written or shared one', async () => {
    const core = await import('../src');
    const doc = core.createGroupDoc();
    const empty = core.createNote(doc, { by: 'me' });
    core.noteFragment(doc, empty).insert(0, [paragraph('')]);
    core.saveVersion(doc, { noteId: empty, by: 'me', byName: 'Me', force: true });
    expect(core.dropIfEmpty(doc, 'x', 'me')).toBe(false);
    expect(core.dropIfEmpty(doc, empty, 'someone-else')).toBe(false);
    expect(core.dropIfEmpty(doc, empty, 'me')).toBe('deleted');
    expect(core.getNote(doc, empty)).toBeNull();
    expect(core.listVersions(doc, empty)).toEqual([]);

    const titled = core.createNote(doc, { by: 'me', title: 'Plan' });
    const written = core.createNote(doc, { by: 'me' });
    core.noteFragment(doc, written).insert(0, [paragraph('words')]);
    const withCard = core.createNote(doc, { by: 'me' });
    core.addCard(doc, { noteId: withCard, front: 'q', back: 'a', by: 'me' });
    for (const id of [titled, written, withCard]) expect(core.dropIfEmpty(doc, id, 'me')).toBe(false);
  });

  it('moves notes to the trash and back', async () => {
    const core = await import('../src');
    const doc = core.createGroupDoc();
    const id = core.createNote(doc, { by: 'me', title: 'Keep' });
    core.setNoteTrashed(doc, id, true);
    expect(core.listNotes(doc).map((n) => n.id)).toEqual([]);
    expect(core.listNotes(doc, { trashed: true }).map((n) => n.id)).toEqual([id]);
    core.setNoteTrashed(doc, id, false);
    expect(core.listNotes(doc).map((n) => n.id)).toEqual([id]);
  });
});
