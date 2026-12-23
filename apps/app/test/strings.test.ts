/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { STRINGS } from '../src/lib/strings';

const SOURCES = import.meta.glob<string>(['../src/**/*.{ts,tsx}', '!../src/lib/strings.ts'], { query: '?raw', import: 'default', eager: true });

describe('strings', () => {
  it('has the same keys in both languages', () => {
    expect(Object.keys(STRINGS.ar).sort()).toEqual(Object.keys(STRINGS.en).sort());
    expect(Object.keys(STRINGS.ar.tools).sort()).toEqual(Object.keys(STRINGS.en.tools).sort());
  });

  it('has none that nothing shows', () => {
    const code = Object.values(SOURCES).join('\n');
    expect(code.length).toBeGreaterThan(50_000);
    const unused = Object.keys(STRINGS.en).filter((key) => !new RegExp(`\\.${key}\\b`).test(code));
    expect(unused).toEqual([]);
  });

  it('is translated: Arabic letters in Arabic, none in English', () => {
    for (const [key, value] of Object.entries(STRINGS.ar)) {
      if (typeof value === 'string' && value.length > 3 && key !== 'joinPlaceholder') expect(value, key).toMatch(/[\u0600-\u06FF]/);
    }
    for (const [key, value] of Object.entries(STRINGS.en)) {
      if (typeof value === 'string') expect(value, key).not.toMatch(/[\u0600-\u06FF]/);
    }
  });
});
