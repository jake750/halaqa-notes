import { describe, expect, it } from 'vitest';
import { draftFromSelection } from '../src/features/cards';

describe('cloze drafts from a highlight', () => {
  it('blanks the occurrence that was selected, not the first one', () => {
    const context = 'ATP is made in the mitochondria; the mitochondria also store calcium.';
    const second = context.lastIndexOf('mitochondria');
    expect(draftFromSelection({ text: 'mitochondria', context, offset: second, empty: false })).toEqual({
      front: 'ATP is made in the mitochondria; the ____ also store calcium.',
      back: 'mitochondria',
    });
    expect(draftFromSelection({ text: 'mitochondria', context, offset: context.indexOf('mitochondria'), empty: false }).front).toBe(
      'ATP is made in the ____; the mitochondria also store calcium.',
    );
  });

  it('accounts for whitespace trimmed around the block and the selection', () => {
    const context = '  The cell wall is made of cellulose.';
    const offset = context.indexOf('cellulose') - 1; // selection started on the space before the word
    expect(draftFromSelection({ text: ' cellulose', context, offset, empty: false })).toEqual({
      front: 'The cell wall is made of ____.',
      back: 'cellulose',
    });
  });

  it('falls back to the first match when the offset is missing or stale', () => {
    expect(draftFromSelection({ text: 'cell', context: 'A cell and a cell.', empty: false }).front).toBe('A ____ and a cell.');
    expect(draftFromSelection({ text: 'cell', context: 'A cell and a cell.', offset: 99, empty: false }).front).toBe('A ____ and a cell.');
  });

  it('leaves the question empty when the selection is the whole block', () => {
    expect(draftFromSelection({ text: 'Krebs cycle', context: 'Krebs cycle', offset: 0, empty: false })).toEqual({ front: '', back: 'Krebs cycle' });
  });

  it('works for Arabic text', () => {
    const context = 'الميتوكوندريا هي محطة الطاقة في الخلية';
    expect(draftFromSelection({ text: 'محطة الطاقة', context, offset: context.indexOf('محطة'), empty: false }).front).toBe(
      'الميتوكوندريا هي ____ في الخلية',
    );
  });
});
