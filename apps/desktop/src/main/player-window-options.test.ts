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
};

describe('playerWindowOptions', () => {
  it('fullscreen window has no frame and no resize frame (M1.2: +14 × +7 px on Windows)', () => {
    const o = playerWindowOptions(
      { mode: 'fullscreen', display: PROJECTOR, outputInfo: info },
      'p',
      false,
    );
    // thickFrame: true would add Windows' invisible 7 px resize borders to the window.
    expect(o.thickFrame).toBe(false);
    expect(o.frame).toBe(false);
    expect(o.hasShadow).toBe(false);
    expect(o.roundedCorners).toBe(false);
    expect(o.resizable).toBe(false);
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
      { mode: 'simulation', near: PROJECTOR, outputInfo: { mode: 'simulation' } },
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
