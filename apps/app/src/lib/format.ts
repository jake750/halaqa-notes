import { intervalParts } from '@halaqa/core';
import { arCount, enCount } from './plural';
import type { Lang } from './strings';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Arabic text with the digits the rest of the interface uses (1 2 3), whatever the device prefers. */
const LOCALE: Record<Lang, string> = { en: 'en', ar: 'ar-u-nu-latn' };

// Creating a formatter costs far more than using one, and lists ask for one per row.
const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormat(lang: Lang, name: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${lang}:${name}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(LOCALE[lang], options)));
  return f;
}

const sameYear = (a: number, b: number) => new Date(a).getFullYear() === new Date(b).getFullYear();

/** "17 Dec", or "17 Dec 2025" once the year is no longer obvious. */
function shortDate(t: number, lang: Lang, now: number): string {
  return sameYear(t, now)
    ? dateFormat(lang, 'day', { day: 'numeric', month: 'short' }).format(t)
    : dateFormat(lang, 'day-year', { day: 'numeric', month: 'short', year: 'numeric' }).format(t);
}

/**
 * "just now", "5 min ago", "yesterday", then a date. Worded here rather than with
 * Intl.RelativeTimeFormat, which some Android builds lack. The unit is picked after rounding,
 * so it never says "60 min ago", and a time slightly in the future (another device's clock)
 * reads as now.
 */
export function relativeTime(t: number, lang: Lang, now = Date.now()): string {
  const ar = lang === 'ar';
  const ago = now - t;
  if (ago < -10 * MINUTE) return shortDate(t, lang, now);
  const minutes = Math.round(ago / MINUTE);
  if (minutes < 1) return ar ? 'الآن' : 'just now';
  if (minutes < 60) return ar ? `قبل ${arCount(minutes, { one: 'دقيقة', two: 'دقيقتين', few: 'دقائق', many: 'دقيقة' })}` : `${minutes} min ago`;
  const hours = Math.round(ago / HOUR);
  if (hours < 24) return ar ? `قبل ${arCount(hours, { one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة' })}` : `${enCount(hours, 'hour')} ago`;
  const days = Math.round(ago / DAY);
  if (days === 1) return ar ? 'أمس' : 'yesterday';
  if (days < 7) return ar ? `قبل ${arCount(days, { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يومًا' })}` : `${days} days ago`;
  return shortDate(t, lang, now);
}

export function dateTime(t: number, lang: Lang, now = Date.now()): string {
  const time: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  return sameYear(t, now) ? dateFormat(lang, 'time', time).format(t) : dateFormat(lang, 'time-year', { ...time, year: 'numeric' }).format(t);
}

export function weekday(t: number, lang: Lang, length: 'narrow' | 'long' = 'narrow'): string {
  return dateFormat(lang, `weekday-${length}`, { weekday: length }).format(t);
}

/** Plain digits and a % sign: Intl adds invisible direction marks in Arabic, which break the layout. */
export function percent(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** Megabytes or kilobytes with the unit kept next to its number. */
export function fileSize(bytes: number, lang: Lang): string {
  const mb = bytes / 1024 / 1024;
  const [value, unit] = mb >= 1 ? [mb.toFixed(1), lang === 'ar' ? 'م.ب' : 'MB'] : [String(Math.max(1, Math.round(bytes / 1024))), lang === 'ar' ? 'ك.ب' : 'KB'];
  return `${value}\u00A0${unit}`;
}

/** A wait in words, to follow "in" or «بعد»: "3 hours", «ساعتين». */
export function waitingTime(ms: number, lang: Lang): string {
  const ar = lang === 'ar';
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return ar ? arCount(minutes, { one: 'دقيقة', two: 'دقيقتين', few: 'دقائق', many: 'دقيقة' }) : enCount(minutes, 'minute');
  const hours = Math.round(ms / HOUR);
  if (hours < 24) return ar ? arCount(hours, { one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة' }) : enCount(hours, 'hour');
  const days = Math.round(ms / DAY);
  return ar ? arCount(days, { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يومًا', hundred: 'يوم' }) : enCount(days, 'day');
}

/** How long until a card comes back, as shown under a grade: "10m", "3d", «10 د», «3 أيام». */
export function interval(ms: number, lang: Lang): string {
  const { value, unit } = intervalParts(ms);
  if (lang !== 'ar') return unit === 'now' ? 'now' : `${value}${unit}`;
  switch (unit) {
    case 'now':
      return 'الآن';
    case 'm':
      return `${value} د`;
    case 'h':
      return `${value} س`;
    case 'd':
      return arCount(value, { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يومًا', hundred: 'يوم' });
    case 'mo':
      return arCount(value, { one: 'شهر', two: 'شهران', few: 'أشهر', many: 'شهرًا', hundred: 'شهر' });
    case 'y':
      return arCount(value, { one: 'سنة', two: 'سنتان', few: 'سنوات', many: 'سنة' });
  }
}

/** Words that belong to the name after them: «عبد الله» is one name, not a first and a last. */
const NAME_PREFIX = /^(عبد|أبو|ابو|أم|ام|ابن|بن|بنت|آل|abu|abd|umm|ibn|bin)$/iu;

/** What to call someone in a greeting. */
export function firstName(name: string): string {
  const parts = name.trim().split(/\s+/u);
  const first = parts[0] ?? '';
  return parts.length > 1 && NAME_PREFIX.test(first) ? `${first} ${parts[1]}` : first;
}

const RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const STRONG_CHAR = /[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

/** Direction of a string from its first strong letter (like dir="auto"), or null if it has none. */
export function textDirection(text: string): 'rtl' | 'ltr' | null {
  const m = STRONG_CHAR.exec(text);
  if (!m) return null;
  return RTL_CHAR.test(m[0]) ? 'rtl' : 'ltr';
}

/**
 * Text as search compares it: no case, accents, harakat or tatweel, and the letters people
 * swap when typing Arabic (أ إ آ ا، ى ي، ة ه، ؤ و، ئ ي) count as the same.
 */
export function foldText(text: string): string {
  return (
    text
      // Splits letters from their marks: é becomes e + accent, أ becomes ا + hamza.
      .normalize('NFKD')
      .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
      .replace(/\u0671/g, '\u0627')
      .replace(/\u0649/g, '\u064a')
      .replace(/\u0629/g, '\u0647')
      .toLowerCase()
  );
}
