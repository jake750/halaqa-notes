interface ArabicForms {
  /** Said instead of "0 …", when there is a natural way to. */
  zero?: string;
  one: string;
  two: string;
  /** 3 to 10: the plural (3 بطاقات). */
  few: string;
  /** 11 to 99: the singular, with tanwin where the word takes it (11 عضوًا). */
  many: string;
  /** 100, 200…: the plain singular (100 عضو). Only needed when it differs from `many`. */
  hundred?: string;
}

/**
 * Arabic counted nouns. One and two are words of their own, and the noun changes with the
 * last two digits of the number: 3 بطاقات but 13 بطاقة and 103 بطاقات.
 */
export function arCount(n: number, forms: ArabicForms): string {
  const hundred = forms.hundred ?? forms.many;
  if (n === 0) return forms.zero ?? `0 ${hundred}`;
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (!Number.isInteger(n)) return `${n} ${hundred}`;
  const tail = n % 100;
  if (tail >= 3 && tail <= 10) return `${n} ${forms.few}`;
  return `${n} ${tail >= 11 ? forms.many : hundred}`;
}

export const enCount = (n: number, one: string, other = `${one}s`): string => `${n} ${n === 1 ? one : other}`;
