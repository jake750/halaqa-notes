import type { Lang } from './i18n';

export function relativeTime(t: number, lang: Lang, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  const diff = (t - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return lang === 'ar' ? 'الآن' : 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day');
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(t);
}

export function dateTime(t: number, lang: Lang): string {
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(t);
}

export function percent(x: number, lang: Lang): string {
  return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(x);
}

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const STRONG_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ֐-ࣿיִ-﷿ﹰ-﻿]/;

/** Direction of a string from its first strong letter (like dir="auto"), or null if it has none. */
export function textDirection(text: string): 'rtl' | 'ltr' | null {
  const m = STRONG_CHAR.exec(text);
  if (!m) return null;
  return RTL_CHAR.test(m[0]) ? 'rtl' : 'ltr';
}
