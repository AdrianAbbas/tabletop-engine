import { describe, expect, it } from 'vitest';
import { coversDisplay, displayPixelSize, shownDisplaySize } from './output-size';

const g = (w: number, h: number, s: number) => ({
  dipWidth: Math.round(w / s),
  dipHeight: Math.round(h / s),
  scaleFactor: s,
});

describe('coversDisplay', () => {
  for (const s of [1, 1.25, 1.5, 1.75, 2]) {
    it(`1920 × 1080 at ${s * 100} %: only the exact size matches`, () => {
      const d = g(1920, 1080, s);
      if (s !== 1.75) expect(displayPixelSize(d)).toEqual({ widthPx: 1920, heightPx: 1080 });
      expect(coversDisplay(d, { widthPx: 1920, heightPx: 1080 })).toBe(true);
      // The M1.2 bug: Windows' invisible borders added 14 × 7 px.
      expect(coversDisplay(d, { widthPx: 1934, heightPx: 1087 })).toBe(false);
      expect(coversDisplay(d, { widthPx: 1919, heightPx: 1080 })).toBe(s === 1.75);
    });
  }

  it('fractional DIP sizes accept only the neighbouring whole pixels', () => {
    // 1024 × 768 at 150 %: Electron reports 683 × 512 DIP (683 × 1.5 = 1024.5).
    const d = { dipWidth: 683, dipHeight: 512, scaleFactor: 1.5 };
    expect(coversDisplay(d, { widthPx: 1024, heightPx: 768 })).toBe(true);
    expect(coversDisplay(d, { widthPx: 1025, heightPx: 768 })).toBe(true);
    expect(coversDisplay(d, { widthPx: 1026, heightPx: 768 })).toBe(false);
    expect(coversDisplay(d, { widthPx: 1038, heightPx: 775 })).toBe(false);
    expect(shownDisplaySize(d, { widthPx: 1024, heightPx: 768 })).toEqual({
      widthPx: 1024,
      heightPx: 768,
    });
  });
});
