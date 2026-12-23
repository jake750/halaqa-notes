import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createGroupDoc, createNote, listCards, listNotes, noteFragment, type ReviewState } from '@halaqa/core';
import { addSampleContent } from '../src/data/sample';
import { pastedPictures } from '../src/editor/image-files';
import { BLANK, draftFromSelection } from '../src/features/cards';
import { nextUp, nextUpText } from '../src/features/nextUp';
import { searchNotes } from '../src/features/search';
import { STRINGS } from '../src/lib/strings';

const select = (context: string, text: string, nth = 0) => {
  let offset = -1;
  for (let i = 0; i <= nth; i++) offset = context.indexOf(text, offset + 1);
  return { empty: false, text, context, offset };
};

describe('highlight to card', () => {
  it('asks with the sentence, not the whole paragraph', () => {
    const p = 'Cells need energy. Mitochondria make most of the ATP. Plants have chloroplasts too.';
    expect(draftFromSelection(select(p, 'Mitochondria'))).toEqual({ front: `${BLANK} make most of the ATP.`, back: 'Mitochondria' });
  });
  it('knows Arabic sentence ends', () => {
    const p = 'ما وظيفة الخلية؟ تنتج الميتوكوندريا الطاقة. ثم تُخزَّن.';
    expect(draftFromSelection(select(p, 'الميتوكوندريا')).front).toBe(`تنتج ${BLANK} الطاقة.`);
  });
  it('puts the blank where the selection is, not at the first match', () => {
    expect(draftFromSelection(select('ATP becomes ADP, then ATP again', 'ATP', 1)).front).toBe(`ATP becomes ADP, then ${BLANK} again`);
  });
  it('does not end a sentence at an abbreviation or a decimal', () => {
    expect(draftFromSelection(select('Some ions, e.g. sodium, need 3.5 pumps', 'sodium')).front).toBe(`Some ions, e.g. ${BLANK}, need 3.5 pumps`);
  });
  it('shortens a very long sentence around the blank', () => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    const { front } = draftFromSelection(select(words, 'word100'));
    expect(front.length).toBeLessThan(300);
    expect(front).toContain(`word99 ${BLANK} word101`);
    expect(front.startsWith('… ')).toBe(true);
  });
  it('leaves the question empty when a whole sentence was selected', () => {
    expect(draftFromSelection(select('Just this.', 'Just this'))).toEqual({ front: '', back: 'Just this' });
  });
});

describe('search', () => {
  const doc = createGroupDoc();
  const add = (title: string, text: string) => {
    const id = createNote(doc, { by: 'a', title });
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText(text)]);
    noteFragment(doc, id).insert(0, [p]);
    return id;
  };
  add('Physics', 'Force equals mass times acceleration');
  add('الأحياء', 'تنتج الميتوكوندريا الطاقة');
  const find = (q: string) => searchNotes(doc, listNotes(doc), q).map((r) => r.note.title);

  it('finds words in titles and bodies', () => {
    expect(find('phys')).toEqual(['Physics']);
    expect(find('ACCELERATION')).toEqual(['Physics']);
    expect(find('nothing like this')).toEqual([]);
  });
  it('finds Arabic without the hamza or the marks', () => {
    expect(find('الاحياء')).toEqual(['الأحياء']);
    expect(find('الطَّاقه')).toEqual(['الأحياء']);
  });
});

describe('sample note', () => {
  it.each(['en', 'ar'] as const)('has a body and cards in %s', (lang) => {
    const doc = createGroupDoc();
    const id = addSampleContent(doc, 'me', lang);
    expect(listNotes(doc).map((n) => n.id)).toEqual([id]);
    expect((noteFragment(doc, id).get(0) as Y.XmlElement).nodeName).toBe('paragraph');
    expect(listCards(doc, id).length).toBeGreaterThan(2);
  });
});

describe('pictures', () => {
  it('fits the longest side, whichever it is', async () => {
    const { fitWithin } = await import('../src/lib/image-size');
    expect(fitWithin(800, 600)).toBeNull();
    expect(fitWithin(4000, 3000)).toEqual({ width: 1200 });
    expect(fitWithin(1080, 9000)).toEqual({ height: 1200 });
  });
});

describe('what an empty review says', () => {
  const NOW = new Date(2026, 5, 10, 20, 0).getTime();
  const HOUR = 3_600_000;
  const card = (id: string) => ({ id, noteId: 'n', front: 'q', back: 'a', quote: '', createdBy: 'a', createdAt: 0 });
  const decks = [{ groupId: 'g', groupName: 'G', cards: [card('a'), card('b')] }];
  const seen = (dueAt: number) => ({ reps: 3, state: 2, dueAt }) as ReviewState;
  const say = (reviews: Record<string, ReviewState>, newPerDay = 20) => nextUp(decks, { reviews, settings: { newPerDay, desiredRetention: 0.9 } }, NOW);

  it('gives the time when a card comes back later today', () => {
    expect(say({ 'g/a': seen(NOW + 2 * HOUR), 'g/b': seen(NOW + 90 * HOUR) })).toEqual({ kind: 'later', in: 2 * HOUR });
    expect(nextUpText({ kind: 'later', in: 2 * HOUR }, STRINGS.en, 'en')).toBe('The next card comes back in 2 hours.');
    expect(nextUpText({ kind: 'later', in: 2 * HOUR }, STRINGS.ar, 'ar')).toBe('تعود البطاقة التالية بعد ساعتين.');
  });
  it('says new cards are waiting when the daily limit is what stopped them', () => {
    expect(say({ 'g/a': seen(NOW + 90 * HOUR) })).toEqual({ kind: 'tomorrow' });
    expect(say({ 'g/a': seen(NOW + 90 * HOUR) }, 0)).toEqual({ kind: 'off' });
  });
  it('gives the days when everything was seen', () => {
    expect(say({ 'g/a': seen(NOW + 72 * HOUR), 'g/b': seen(NOW + 90 * HOUR) })).toEqual({ kind: 'later', in: 72 * HOUR });
    expect(nextUp([], { reviews: {}, settings: { newPerDay: 20, desiredRetention: 0.9 } }, NOW)).toEqual({ kind: 'none' });
  });
});

describe('pasting', () => {
  const data = (text: string, ...types: string[]) => ({ files: types.map((type) => ({ type, name: 'x' })) as unknown as FileList, getData: (kind: string) => (kind === 'text/plain' ? text : '') });

  it('takes a copied picture, and the text when Word or Excel send a picture of it too', () => {
    expect(pastedPictures(data('', 'image/png'))).toHaveLength(1);
    expect(pastedPictures(data('A table', 'image/png'))).toHaveLength(0);
    expect(pastedPictures(data('', 'application/pdf'))).toHaveLength(0);
    expect(pastedPictures(null)).toHaveLength(0);
  });
});
