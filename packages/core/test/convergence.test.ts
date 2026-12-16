import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  createNote,
  fragmentText,
  initGroup,
  listCards,
  listNotes,
  noteFragment,
  notePlainText,
  setNoteTitle,
  getNote,
} from '../src';
import { OfflineClient, mulberry32, paragraph, syncDocs } from './helpers';

function seedGroup() {
  const alice = new OfflineClient(1);
  const bob = new OfflineClient(2);
  initGroup(alice.doc, { name: 'Anatomy 101', by: 'alice', now: 1 });
  const noteId = createNote(alice.doc, { by: 'alice', title: 'Heart', id: 'n1', now: 1 });
  noteFragment(alice.doc, noteId).insert(0, [paragraph('The heart has four chambers.')]);
  alice.flushTo(bob.doc);
  return { alice, bob, noteId };
}

describe('offline edits converge', () => {
  it('two people typing in the same paragraph while offline keep both edits', () => {
    const { alice, bob, noteId } = seedGroup();
    expect(notePlainText(bob.doc, noteId)).toBe('The heart has four chambers.');

    // Both go offline and edit the same sentence.
    const aText = (noteFragment(alice.doc, noteId).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    const bText = (noteFragment(bob.doc, noteId).get(0) as Y.XmlElement).get(0) as Y.XmlText;
    aText.insert(4, 'human ');
    aText.format(0, 3, { bold: true });
    bText.insert(bText.length - 1, ': two atria and two ventricles');
    bText.delete(0, 4); // Bob removes "The "

    alice.flushTo(bob.doc);
    bob.flushTo(alice.doc);

    const a = notePlainText(alice.doc, noteId);
    expect(a).toBe(notePlainText(bob.doc, noteId));
    expect(a).toContain('human heart');
    expect(a).toContain('two atria and two ventricles');
    expect(noteFragment(alice.doc, noteId).toString()).toBe(noteFragment(bob.doc, noteId).toString());
  });

  it('concurrent title edits merge instead of last-writer-wins', () => {
    const { alice, bob, noteId } = seedGroup();
    setNoteTitle(alice.doc, noteId, 'Heart anatomy');
    setNoteTitle(bob.doc, noteId, 'The Heart');
    alice.flushTo(bob.doc);
    bob.flushTo(alice.doc);
    const title = getNote(alice.doc, noteId)!.title;
    expect(title).toBe(getNote(bob.doc, noteId)!.title);
    expect(title).toContain('anatomy');
    expect(title).toContain('The');
  });

  it('notes and cards created on both sides while offline all survive', () => {
    const { alice, bob } = seedGroup();
    createNote(alice.doc, { by: 'alice', title: 'Lungs', id: 'a1' });
    createNote(bob.doc, { by: 'bob', title: 'Kidneys', id: 'b1' });
    addCard(alice.doc, { noteId: 'n1', front: 'How many chambers?', back: 'Four', by: 'alice', id: 'c1' });
    addCard(bob.doc, { noteId: 'n1', front: 'Upper chambers?', back: 'Atria', by: 'bob', id: 'c2' });
    syncDocs(alice.doc, bob.doc);
    expect(listNotes(alice.doc).map((n) => n.id).sort()).toEqual(['a1', 'b1', 'n1']);
    expect(listCards(bob.doc).map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });

  it('Arabic and English in one paragraph survive concurrent edits intact', () => {
    const { alice, bob, noteId } = seedGroup();
    const frag = noteFragment(alice.doc, noteId);
    frag.insert(1, [paragraph('القلب = heart')]);
    alice.flushTo(bob.doc);
    const aT = (noteFragment(alice.doc, noteId).get(1) as Y.XmlElement).get(0) as Y.XmlText;
    const bT = (noteFragment(bob.doc, noteId).get(1) as Y.XmlElement).get(0) as Y.XmlText;
    aT.insert(0, 'كلمة: ');
    bT.insert(bT.length, ' (cardiac)');
    syncDocs(alice.doc, bob.doc);
    expect(notePlainText(bob.doc, noteId).split('\n')[1]).toBe('كلمة: القلب = heart (cardiac)');
    expect(notePlainText(alice.doc, noteId)).toBe(notePlainText(bob.doc, noteId));
  });

  it('three clients, random offline edits, any delivery order: identical documents (fuzz)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = mulberry32(seed);
      const clients = [new OfflineClient(10), new OfflineClient(20), new OfflineClient(30)];
      const [first] = clients;
      noteFragment(first!.doc, 'n').insert(0, [paragraph('seed')]);
      for (const c of clients.slice(1)) Y.applyUpdate(c.doc, Y.encodeStateAsUpdate(first!.doc), 'remote');
      first!.outbox.length = 0;

      for (let round = 0; round < 3; round++) {
        for (const client of clients) {
          const frag = noteFragment(client.doc, 'n');
          const ops = 1 + Math.floor(rand() * 8);
          for (let i = 0; i < ops; i++) randomEdit(frag, rand);
        }
        // Partial gossip between random pairs while still "offline" from the rest.
        const a = clients[Math.floor(rand() * 3)]!;
        const b = clients[Math.floor(rand() * 3)]!;
        if (a !== b) a.flushTo(b.doc, rand);
      }
      // Everyone reconnects: deliver everything to everyone in random order.
      const updates = clients.map((c) => Y.encodeStateAsUpdate(c.doc));
      for (const c of clients) {
        const order = [0, 1, 2].sort(() => rand() - 0.5);
        for (const i of order) Y.applyUpdate(c.doc, updates[i]!, 'remote');
      }
      const snapshots = clients.map((c) => noteFragment(c.doc, 'n').toString());
      expect(new Set(snapshots).size, `seed ${seed}`).toBe(1);
      expect(fragmentText(noteFragment(clients[0]!.doc, 'n')).length).toBeGreaterThanOrEqual(0);
    }
  });
});

function randomEdit(frag: Y.XmlFragment, rand: () => number) {
  const words = ['alpha', 'βeta', 'قلب', 'mitosis', '∑x', 'ATP', ' ', '\u{1F9E0}'];
  const pick = () => words[Math.floor(rand() * words.length)]!;
  const roll = rand();
  if (frag.length === 0 || roll < 0.15) {
    frag.insert(Math.floor(rand() * (frag.length + 1)), [paragraph(pick())]);
    return;
  }
  const block = frag.get(Math.floor(rand() * frag.length)) as Y.XmlElement;
  const text = block.get(0) as Y.XmlText | undefined;
  if (!text) return;
  if (roll < 0.6) text.insert(Math.floor(rand() * (text.length + 1)), pick());
  else if (roll < 0.8 && text.length > 0) {
    const at = Math.floor(rand() * text.length);
    text.delete(at, Math.min(text.length - at, 1 + Math.floor(rand() * 4)));
  } else if (roll < 0.92 && text.length > 0) {
    text.format(0, Math.ceil(rand() * text.length), { bold: rand() < 0.5 ? true : null });
  } else if (frag.length > 1) {
    frag.delete(Math.floor(rand() * frag.length), 1);
  }
}
