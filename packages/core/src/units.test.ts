import { describe, expect, it } from 'vitest';
import { MM_PER_INCH, inchesToMm, mmToInches } from './index';

describe('units', () => {
  it('uses the exact international inch', () => {
    expect(MM_PER_INCH).toBe(25.4);
  });

  it('converts a standard 1-inch grid square to 25.4 mm', () => {
    expect(inchesToMm(1)).toBe(25.4);
    expect(inchesToMm(12)).toBeCloseTo(304.8, 10);
  });

  it('round-trips mm -> inches -> mm', () => {
    for (const mm of [0, 1, 25.4, 123.456, 1000]) {
      expect(inchesToMm(mmToInches(mm))).toBeCloseTo(mm, 10);
    }
  });
});
