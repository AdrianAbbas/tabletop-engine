import { describe, expect, it } from 'vitest';
import { isValidMeasurement, MAX_FIT_ATTEMPTS, OutputFitter } from './output-fit';

const FHD = { widthPx: 1920, heightPx: 1080 };
const FHD_DISPLAY = { dipWidth: 1920, dipHeight: 1080, scaleFactor: 1 };

describe('OutputFitter', () => {
  it('does nothing when the size matches', () => {
    expect(new OutputFitter().decide(FHD_DISPLAY, FHD)).toEqual({ kind: 'ok' });
  });

  it('refit → exact cover → compensated covers → give up', () => {
    const f = new OutputFitter();
    const off = { widthPx: 1934, heightPx: 1087 };
    expect(f.decide(FHD_DISPLAY, off)).toEqual({ kind: 'refit' });
    expect(f.decide(FHD_DISPLAY, off)).toEqual({ kind: 'cover', shrinkPx: { dx: 0, dy: 0 } });
    expect(f.decide(FHD_DISPLAY, off)).toEqual({ kind: 'cover', shrinkPx: { dx: 14, dy: 7 } });
    // Overshot by 2 px: the correction accumulates.
    expect(f.decide(FHD_DISPLAY, { widthPx: 1918, heightPx: 1080 })).toEqual({
      kind: 'cover',
      shrinkPx: { dx: 12, dy: 7 },
    });
    expect(f.attempts).toBe(MAX_FIT_ATTEMPTS);
    expect(f.decide(FHD_DISPLAY, off)).toEqual({ kind: 'give-up' });
    f.reset();
    expect(f.decide(FHD_DISPLAY, off)).toEqual({ kind: 'refit' });
  });

  it('validates sizes coming from the player page', () => {
    expect(isValidMeasurement({ widthPx: 1920, heightPx: 1080, devicePixelRatio: 1.25 })).toBe(
      true,
    );
    expect(isValidMeasurement({ widthPx: 1920.5, heightPx: 1080, devicePixelRatio: 1 })).toBe(
      false,
    );
    expect(isValidMeasurement({ widthPx: -1, heightPx: 1080, devicePixelRatio: 1 })).toBe(false);
    expect(isValidMeasurement({ widthPx: 1, heightPx: 1, devicePixelRatio: 0 })).toBe(false);
    expect(isValidMeasurement({ widthPx: '1920', heightPx: 1080, devicePixelRatio: 1 })).toBe(
      false,
    );
    expect(isValidMeasurement(null)).toBe(false);
  });
});
