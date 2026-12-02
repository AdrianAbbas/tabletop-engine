import type { BrowserWindowConstructorOptions } from 'electron';
import type { PlayerWindowSpec, Rect } from './display-manager';

export const SIMULATION_SIZE = { width: 960, height: 540 };

/** Window bounds in DIP: the whole display for fullscreen, a centred 960 × 540 for simulation. */
export function initialPlayerBounds(spec: PlayerWindowSpec): Rect {
  if (spec.mode === 'fullscreen') return { ...spec.display.bounds };
  const b = spec.near.bounds;
  return {
    x: Math.round(b.x + (b.width - SIMULATION_SIZE.width) / 2),
    y: Math.round(b.y + (b.height - SIMULATION_SIZE.height) / 2),
    ...SIMULATION_SIZE,
  };
}

/**
 * Electron options for the player window (no Electron runtime imports, so
 * this is unit-tested).
 *
 * Fullscreen window: frameless, but **resizable** and with Electron's default
 * `thickFrame`. Why (M1.2 physical check: 1934 × 1087 on a 1920 × 1080 screen):
 *
 * - `resizable: false` made Electron pin the window's minimum and maximum size
 *   to its own size on every `setBounds()`, and on Windows those limits are
 *   enlarged by the frame's border insets — Windows' invisible resize borders,
 *   7 px left + 7 px right + 7 px bottom, none on top. The window was forced
 *   14 px wider and 7 px taller than the screen. A resizable window has no
 *   such limits. (Electron 45 `native_window_views.cc`: `SetBounds`,
 *   `GetContentSizeConstraints`.)
 * - `thickFrame` stays on: without it Electron can't use real fullscreen on
 *   Windows and only sets the window's bounds in Windows-scaled pixels, which
 *   is off by a pixel at fractional scales and doesn't hide the taskbar. Real
 *   fullscreen covers the monitor's exact physical pixels at any scale.
 *
 * Fullscreen has no frame, so the window can't actually be resized or moved
 * by hand.
 */
export function playerWindowOptions(
  spec: PlayerWindowSpec,
  preload: string,
  allowDevTools: boolean,
): BrowserWindowConstructorOptions {
  const fullscreen = spec.mode === 'fullscreen';
  return {
    ...initialPlayerBounds(spec),
    title: fullscreen ? 'Tabletop Engine — Player' : 'Tabletop Engine — Player (simulation)',
    show: false,
    frame: !fullscreen,
    thickFrame: true,
    hasShadow: !fullscreen,
    roundedCorners: !fullscreen,
    // Must stay true, see above.
    resizable: true,
    movable: !fullscreen,
    minimizable: !fullscreen,
    maximizable: !fullscreen,
    fullscreenable: true,
    // Fullscreen: bounds are the window's outer edge = drawable area (no frame).
    // Simulation: 960 × 540 of content, plus the title bar.
    useContentSize: !fullscreen,
    enableLargerThanScreen: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: allowDevTools,
      spellcheck: false,
      // The table must keep animating while the DM works in the other window.
      backgroundThrottling: false,
    },
  };
}
