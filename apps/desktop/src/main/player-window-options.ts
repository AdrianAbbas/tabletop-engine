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
 * Fullscreen window: no frame **and no resize frame**. Electron gives
 * frameless windows the `WS_THICKFRAME` style on Windows by default
 * (`thickFrame: true`) for snapping and the drop shadow; that style brings
 * Windows' invisible resize borders (7 px left, right and bottom at 100 %, none
 * on top). They were counted into the player window, which came out 14 px too
 * wide and 7 px too tall (M1.2 physical check: 1934 × 1087 on 1920 × 1080).
 * `thickFrame: false` removes the style, so the window's drawable area is
 * exactly its bounds; `hasShadow`/`roundedCorners` off for the same reason
 * (Windows 11 would round the corners of a frameless window).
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
    thickFrame: !fullscreen,
    hasShadow: !fullscreen,
    roundedCorners: !fullscreen,
    resizable: !fullscreen,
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
