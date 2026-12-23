import { describe, expect, it } from 'vitest';
import { tailRoom, type } from '../src/ui/theme';

describe('room for the tails of Arabic letters', () => {
  it('fits the dots of a final yeh in every text size', () => {
    for (const { size, line } of Object.values(type)) {
      const belowBaseline = 0.275 * size + (line - 1.3 * size) / 2;
      expect(belowBaseline + tailRoom(size, line)).toBeGreaterThanOrEqual(0.45 * size);
    }
  });

  it('adds nothing where the line already has the room', () => {
    expect(tailRoom(16, 32)).toBe(0);
  });
});