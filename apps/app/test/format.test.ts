import { describe, expect, it } from 'vitest';
import { dateTime, fileSize, firstName, foldText, interval, percent, relativeTime, textDirection, weekday } from '../src/lib/format';
import { arCount, enCount } from '../src/lib/plural';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 5, 17, 15, 0).getTime();
/** Eastern Arabic digits: the app writes 1, 2, 3 in both languages. */
const EASTERN = /[٠-٩۰-۹]/;

describe('numbers in words', () => {
  const card = (n: number) => arCount(n, { zero: 'لا بطاقات', one: 'بطاقة واحدة', two: 'بطاقتان', few: 'بطاقات', many: 'بطاقة' });
  it('follows Arabic counting', () => {
    expect([0, 1, 2].map(card)).toEqual(['لا بطاقات', 'بطاقة واحدة', 'بطاقتان']);
    for (const n of [3, 10, 103, 110]) expect(card(n)).toBe(`${n} بطاقات`);
    for (const n of [11, 99, 111, 200]) expect(card(n)).toBe(`${n} بطاقة`);
  });
  it('follows English counting', () => {
    expect([0, 1, 2].map((n) => enCount(n, 'card'))).toEqual(['0 cards', '1 card', '2 cards']);
  });
});

describe('times', () => {
  it('never says 60 minutes or 24 hours', () => {
    for (const lang of ['en', 'ar'] as const) {
      for (let ago = 0; ago < 3 * DAY; ago += 7 * MIN + 13_000) {
        const text = relativeTime(NOW - ago, lang, NOW);
        expect(text).not.toMatch(/\b(60|24)\b/);
        expect(text).not.toMatch(EASTERN);
      }
    }
  });
  it('treats a clock that runs ahead as now, not as the future', () => {
    expect(relativeTime(NOW + 5 * MIN, 'en', NOW)).toBe(relativeTime(NOW, 'en', NOW));
  });
  it('shows the year only when it is another year', () => {
    expect(dateTime(NOW - 30 * DAY, 'en', NOW)).not.toContain('2026');
    expect(dateTime(new Date(2024, 2, 3, 9, 5).getTime(), 'en', NOW)).toContain('2024');
    expect(dateTime(new Date(2024, 2, 3, 9, 5).getTime(), 'ar', NOW)).not.toMatch(EASTERN);
  });
  it('names review intervals in both languages', () => {
    for (const ms of [MIN, 10 * MIN, HOUR, DAY, 12 * DAY, 60 * DAY, 800 * DAY]) {
      expect(interval(ms, 'en')).toMatch(/\d/);
      expect(interval(ms, 'ar').length).toBeGreaterThan(0);
      expect(interval(ms, 'ar')).not.toMatch(EASTERN);
    }
  });
  it('names weekdays', () => {
    expect(weekday(NOW, 'en', 'long')).toBe('Wednesday');
    expect(weekday(NOW, 'ar', 'long')).toBe('الأربعاء');
  });
});

describe('other formatting', () => {
  it('writes sizes and percentages', () => {
    expect(fileSize(500, 'en')).toMatch(/\d/);
    // The space can't break the line between the number and its unit.
    expect(fileSize(2_400_000, 'en')).toBe('2.3\u00A0MB');
    expect(fileSize(2_400_000, 'ar')).not.toMatch(EASTERN);
    expect(percent(0.876)).toBe('88%');
  });
  it('takes a first name', () => {
    expect(firstName('  Sara  Ali ')).toBe('Sara');
    expect(firstName('')).toBe('');
  });
  it('reads the direction from the first letter', () => {
    expect(textDirection('123 مرحبا')).toBe('rtl');
    expect(textDirection('(Hello) مرحبا')).toBe('ltr');
  });
  it('folds Arabic spelling variants and case for search', () => {
    expect(foldText('الأَحْيَاء')).toBe(foldText('الاحياء'));
    expect(foldText('مدرسة')).toBe(foldText('مدرسه'));
    expect(foldText('CAFÉ')).toBe(foldText('café'));
  });
});
