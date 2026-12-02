import { BrowserWindow } from 'electron';
import type { OutputInfo, PlayerEventChannel } from '../shared/api';
import type {
  DisplayLike,
  PlayerWindowEvents,
  PlayerWindowHandle,
  PlayerWindowSpec,
} from './display-manager';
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
 * Fullscreen: borderless, covers the whole display (taskbar included), no
 * menu, no cursor (CSS), not resizable or movable, opened without taking
 * focus from the DM window. Simulation: an ordinary resizable window.
 */
export function createPlayerWindow(
  spec: PlayerWindowSpec,
  events: PlayerWindowEvents,
  options: PlayerWindowOptions,
): PlayerWindowHandle {
  const fullscreen = spec.mode === 'fullscreen';
  const near = spec.mode === 'fullscreen' ? spec.display : spec.near;
  const simW = 960;
  const simH = 540;
  const bounds = fullscreen
    ? { ...near.bounds }
    : {
        x: Math.round(near.bounds.x + (near.bounds.width - simW) / 2),
        y: Math.round(near.bounds.y + (near.bounds.height - simH) / 2),
        width: simW,
        height: simH,
      };

  const win = new BrowserWindow({
    ...bounds,
    title: fullscreen ? 'Tabletop Engine — Player' : 'Tabletop Engine — Player (simulation)',
    show: false,
    frame: !fullscreen,
    resizable: !fullscreen,
    movable: !fullscreen,
    minimizable: !fullscreen,
    maximizable: !fullscreen,
    fullscreenable: true,
    useContentSize: !fullscreen,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: options.allowDevTools,
      spellcheck: false,
      // The table must keep animating while the DM works in the other window.
      backgroundThrottling: false,
    },
  });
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
    win.setBounds({ ...display.bounds });
    win.setFullScreen(true);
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
      const b = win.isDestroyed() ? null : win.getBounds();
      const d = display.bounds;
      if (b && (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height)) {
        fit(display);
      }
      this.send('player:outputInfo', info);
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
