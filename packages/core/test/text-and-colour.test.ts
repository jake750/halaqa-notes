import { describe, expect, it } from 'vitest';
import { colorFor, inkOn, latexToText, readable } from '../src';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe('member colours', () => {
  const colours = [...new Set(Array.from({ length: 200 }, (_, i) => colorFor(`member-${i}`)))];
  it('carry a readable initial or name', () => {
    for (const c of colours) expect(contrast(c, inkOn(c)), c).toBeGreaterThanOrEqual(4.5);
  });
  it('can be read as text on the page', () => {
    for (const c of colours) {
      expect(contrast(readable(c, 'light'), '#FFFFFF'), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readable(c, 'dark'), '#1A1A18'), c).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('formulas as text', () => {
  it.each([
    ['E = mc^2', 'E = mc²'],
    ['\\mathrm{C_6H_{12}O_6}', 'C₆H₁₂O₆'],
    ['\\frac{a}{b}', 'a/b'],
    ['\\frac{x+1}{2}', '(x+1)/2'],
    ['\\sqrt{x}', '√x'],
    ['a \\rightarrow b', 'a → b'],
    ['\\alpha \\le \\beta', 'α ≤ β'],
    ['x^{n+1}', 'xⁿ⁺¹'],
    ['', ''],
  ])('%s reads as %s', (latex, text) => {
    expect(latexToText(latex)).toBe(text);
  });
  it('survives unfinished input', () => {
    for (const s of ['\\frac{a', '}{', '\\', '^', '_{', '\\sqrt{\\frac{1}{2']) expect(typeof latexToText(s)).toBe('string');
  });
});
