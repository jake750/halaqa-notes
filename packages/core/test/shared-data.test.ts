import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  buildQueue,
  createGroupDoc,
  createNote,
  createPersonalDoc,
  DEFAULT_SETTINGS,
  getNote,
  getSettings,
  groupName,
  initGroup,
  listCards,
  listGroups,
  listMembers,
  listNotes,
  listVersions,
  notePlainText,
  notePreview,
  noteFragment,
  removeMember,
  renameGroup,
  setNoteTrashed,
  updateCard,
  updateSettings,
  upsertMember,
} from '../src';
import { paragraph } from './helpers';

/** A line made of text, inline elements and more text, the way y-prosemirror stores it. */
function line(...parts: (string | Y.XmlElement)[]) {
  const p = new Y.XmlElement('paragraph');
  p.insert(
    0,
    parts.map((part) => (typeof part === 'string' ? new Y.XmlText(part) : part)),
  );
  return p;
}
function element(name: string, attrs: Record<string, string> = {}, children: (Y.XmlElement | Y.XmlText)[] = []) {
  const el = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (children.length > 0) el.insert(0, children);
  return el;
}

describe('broken entries from another device never break the readers', () => {
  it('notes: skips what is not a note and clamps impossible dates', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a', title: 'Fine' });
    const notes = doc.getMap<unknown>('notes');
    notes.set('junk', 'not a note');
    const bad = new Y.Map<unknown>();
    bad.set('updatedAt', Number.POSITIVE_INFINITY);
    bad.set('createdAt', 'yesterday');
    bad.set('createdBy', { evil: true });
    notes.set('bad', bad);

    expect(listNotes(doc).map((n) => n.id).sort()).toEqual(['bad', id].sort());
    expect(getNote(doc, 'junk')).toBeNull();
    const read = getNote(doc, 'bad')!;
    expect(read).toMatchObject({ createdAt: 0, updatedAt: 0, createdBy: '', title: '' });
    expect(() => new Date(read.updatedAt).toISOString()).not.toThrow();
  });

  it('members, cards and versions: keeps the good ones', () => {
    const doc = createGroupDoc();
    upsertMember(doc, { id: 'a', name: 'Amal', color: '#30A46C', joinedAt: 1 });
    doc.getMap<unknown>('members').set('b', null);
    doc.getMap<unknown>('members').set('c', { name: 7, color: 'url(x)', joinedAt: Number.NaN });
    const members = listMembers(doc);
    expect(members.map((m) => m.id).sort()).toEqual(['a', 'c']);
    expect(members.find((m) => m.id === 'c')).toMatchObject({ name: '', joinedAt: 0, color: expect.stringMatching(/^#[0-9A-F]{6}$/i) });

    const card = addCard(doc, { noteId: 'n', front: 'q', back: 'a', by: 'a' });
    doc.getMap<unknown>('cards').set('x', 12);
    doc.getMap<unknown>('cards').set('y', { noteId: 'n', front: null, createdAt: 1 });
    expect(listCards(doc).map((c) => c.id).sort()).toEqual([card.id, 'y'].sort());
    expect(listCards(doc).find((c) => c.id === 'y')).toMatchObject({ front: '', back: '', quote: '' });

    doc.getArray<unknown>('versions').push([null, { noteId: 'n', id: 'v' }]);
    expect(listVersions(doc, 'n')).toEqual([]);
  });

  it('settings outside their range are brought back into it', () => {
    const me = createPersonalDoc();
    updateSettings(me, { newPerDay: -5, desiredRetention: 1.4 });
    expect(getSettings(me)).toEqual({ newPerDay: 0, desiredRetention: 0.97 });
    updateSettings(me, { newPerDay: Number.NaN });
    expect(getSettings(me).newPerDay).toBe(DEFAULT_SETTINGS.newPerDay);
  });

  it('groups without a key are left out', () => {
    const me = createPersonalDoc();
    me.getMap<unknown>('groups').set('x', { id: 'x' });
    me.getMap<unknown>('groups').set('y', { id: 'y', secret: 's'.repeat(24), name: 'Y', joinedAt: 1 });
    expect(listGroups(me).map((g) => g.id)).toEqual(['y']);
    expect(buildQueue(me, [], 0, 0)).toEqual([]);
  });
});

describe('writes that change nothing leave no trace', () => {
  it('renaming, trashing and card edits only write real changes', () => {
    const doc = createGroupDoc();
    initGroup(doc, { name: 'Bio', by: 'a' });
    const id = createNote(doc, { by: 'a' });
    const card = addCard(doc, { noteId: id, front: 'q', back: 'a', by: 'a' });
    let updates = 0;
    doc.on('update', () => updates++);

    expect(renameGroup(doc, '  Bio ')).toBe(false);
    expect(renameGroup(doc, '   ')).toBe(false);
    setNoteTrashed(doc, id, false);
    updateCard(doc, card.id, { front: ' q ', back: 'a' });
    removeMember(doc, 'nobody');
    expect(updates).toBe(0);

    expect(renameGroup(doc, ' Biology ')).toBe(true);
    expect(groupName(doc)).toBe('Biology');
    updateCard(doc, card.id, { back: ' b ' });
    expect(listCards(doc)[0]).toMatchObject({ front: 'q', back: 'b', id: card.id });
    expect(updates).toBe(2);
  });
});

describe('plain text of a note', () => {
  it('keeps an inline formula on its line and a line break as a line break', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [
      line('Energy is ', element('inlineMath', { latex: 'E=mc^2' }), ' here.'),
      line('first', element('hardBreak'), 'second'),
      element('blockMath', { latex: 'a^2+b^2' }),
    ]);
    expect(notePlainText(doc, id)).toBe('Energy is E=mc^2 here.\nfirst\nsecond\na^2+b^2');
  });

  it('list items keep one line each, without blank lines for empty ones', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a' });
    const item = (text: string) => element('listItem', {}, [paragraph(text)]);
    noteFragment(doc, id).insert(0, [element('bulletList', {}, [item('one'), item(''), item('two')]), paragraph('end')]);
    expect(notePlainText(doc, id)).toBe('one\ntwo\nend');
  });

  it('previews read the start of a note only, on one line, without splitting an emoji', () => {
    const doc = createGroupDoc();
    const id = createNote(doc, { by: 'a' });
    noteFragment(doc, id).insert(0, [paragraph('Cells  are'), paragraph(''), paragraph('small.')]);
    expect(notePreview(doc, id, 140)).toBe('Cells are small.');
    expect(notePreview(doc, id, 8)).toBe('Cells ar…');
    const emoji = createNote(doc, { by: 'a' });
    noteFragment(doc, emoji).insert(0, [paragraph('ab🧠cd')]);
    expect(notePreview(doc, emoji, 3)).toBe('ab…');
    expect(notePreview(doc, emoji, 4)).toBe('ab🧠…');
  });
});
