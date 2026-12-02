import { BrowserWindow } from 'electron';
import type { OutputInfo, PlayerEventChannel } from '../shared/api';
import type {
  DisplayLike,
  PlayerWindowEvents,
  PlayerWindowHandle,
  PlayerWindowSpec,
} from './display-manager';
import { playerWindowOptions } from './player-window-options';
import { hardenWebContents } from './security';

export interface PlayerWindowOptions {
  preload: string;
  allowDevTools: boolean;
  load(win: BrowserWindow): void;
  /** Called once the window is visible (used to hand focus back to the DM window). */
  onShown(): void;
}

/**
 * Creates the real player window.
 *
 * Fullscreen: borderless, real OS fullscreen on the display (taskbar
 * included), no menu, no cursor (CSS), opened without taking focus from the
 * DM window. See `player-window-options.ts` for why it is "resizable". Simulation: an ordinary resizable window.
 */
export function createPlayerWindow(
  spec: PlayerWindowSpec,
  events: PlayerWindowEvents,
  options: PlayerWindowOptions,
): PlayerWindowHandle {
  const win = new BrowserWindow(playerWindowOptions(spec, options.preload, options.allowDevTools));
  win.removeMenu();
  // Keep our window title (the page sets its own once it knows the mode).
  win.on('page-title-updated', (e) => e.preventDefault());
  hardenWebContents(win.webContents);
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});

  let closingOnPurpose = false;
  let outputInfo: OutputInfo = spec.outputInfo;

  const fit = (display: DisplayLike) => {
    if (win.isDestroyed()) return;
    if (win.isFullScreen()) win.setFullScreen(false);
    win.setAlwaysOnTop(false);
    win.setBounds({ ...display.bounds });
    win.setFullScreen(true);
  };

  /** Fallback: cover the display by hand (no OS fullscreen), above the taskbar. */
  const cover = (display: DisplayLike, shrinkPx: { dx: number; dy: number }) => {
    if (win.isDestroyed()) return;
    if (win.isFullScreen()) win.setFullScreen(false);
    win.setAlwaysOnTop(true, 'screen-saver');
    const s = display.scaleFactor || 1;
    const d = display.bounds;
    win.setBounds({
      x: d.x,
      y: d.y,
      width: Math.max(1, Math.round(d.width - shrinkPx.dx / s)),
      height: Math.max(1, Math.round(d.height - shrinkPx.dy / s)),
    });
  };

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.showInactive();
    if (spec.mode === 'fullscreen') fit(spec.display);
    options.onShown();
  });

  for (const e of ['move', 'moved', 'resize'] as const) {
    win.on(e as 'move', () => events.onBoundsChanged());
  }
  win.on('closed', () => {
    if (!closingOnPurpose) events.onClosedExternally();
  });
  win.webContents.on('did-finish-load', () => {
    if (!win.isDestroyed()) win.webContents.send('player:outputInfo', outputInfo);
  });

  options.load(win);
  const webContentsId = win.webContents.id;

  return {
    webContentsId,
    getBounds: () => (win.isDestroyed() ? { x: 0, y: 0, width: 0, height: 0 } : win.getBounds()),
    place(display, info) {
      outputInfo = info;
      fit(display);
      this.send('player:outputInfo', info);
    },
    refit(display) {
      fit(display);
    },
    cover(display, shrinkPx) {
      cover(display, shrinkPx);
    },
    send(channel: PlayerEventChannel, data: unknown) {
      if (!win.isDestroyed()) win.webContents.send(channel, data);
    },
    close() {
      closingOnPurpose = true;
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
