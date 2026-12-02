import { defaultOutputGeometry } from '@tabletop/core';
import { describe, expect, it } from 'vitest';
import type { DisplayLike } from './display-manager';
import { playerWindowOptions } from './player-window-options';

const PROJECTOR: DisplayLike = {
  id: 2,
  label: 'BenQ',
  bounds: { x: 2048, y: 0, width: 1536, height: 864 },
  size: { width: 1536, height: 864 },
  scaleFactor: 1.25,
};
const info = {
  mode: 'fullscreen' as const,
  displayName: 'BenQ',
  widthPx: 1920,
  heightPx: 1080,
  dipWidth: 1536,
  dipHeight: 864,
  scaleFactor: 1.25,
  testPattern: false,
  tableMm: { width: 406.4, height: 228.6 },
  refreshHz: 60,
  geometry: defaultOutputGeometry(),
  calibrationName: null,
  overlay: null,
};

describe('playerWindowOptions', () => {
  it('fullscreen window: frameless, resizable, real fullscreen (M1.2: +14 × +7 px on Windows)', () => {
    const o = playerWindowOptions(
      { mode: 'fullscreen', display: PROJECTOR, outputInfo: info },
      'p',
      false,
    );
    // resizable: false pinned the window's size limits, which Electron enlarges on
    // Windows by the invisible 7 px resize borders: the window came out 14 × 7 too big.
    expect(o.resizable).toBe(true);
    // thickFrame: false would make setFullScreen() only set DIP bounds (±1 px at
    // fractional scales, taskbar not hidden) instead of real fullscreen.
    expect(o.thickFrame).toBe(true);
    expect(o.frame).toBe(false);
    expect(o.hasShadow).toBe(false);
    expect(o.roundedCorners).toBe(false);
    expect(o.enableLargerThanScreen).toBe(false);
    // Bounds = the display, no content-size adjustment.
    expect(o.useContentSize).toBe(false);
    expect({ x: o.x, y: o.y, width: o.width, height: o.height }).toEqual(PROJECTOR.bounds);
    expect(o.webPreferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      devTools: false,
    });
  });

  it('simulation window is an ordinary framed window', () => {
    const o = playerWindowOptions(
      {
        mode: 'simulation',
        near: PROJECTOR,
        outputInfo: {
          mode: 'simulation',
          testPattern: false,
          tableMm: { width: 1, height: 1 },
          refreshHz: 60,
        },
      },
      'p',
      true,
    );
    expect(o.frame).toBe(true);
    expect(o.thickFrame).toBe(true);
    expect(o.resizable).toBe(true);
    expect(o.useContentSize).toBe(true);
    expect(o.width).toBe(960);
  });
});
