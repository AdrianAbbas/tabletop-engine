import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from 'electron';
import { createCampaignState } from '@tabletop/core';
import type {
  DmInvokeChannel,
  PlayerHello,
  PlayerInvokeChannel,
  PlayerSendChannel,
} from '../shared/api';
import { DisplayManager, type ScreenEvent, type ScreenLike } from './display-manager';
import { Engine } from './engine';
import { isValidMeasurement } from './output-fit';
import { createPlayerWindow } from './player-window';
import { hardenWebContents } from './security';
import { loadPlayerSettings, savePlayerSettings, settingsPath } from './settings';

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL'];

// Lets the e2e tests use a throw-away settings folder.
const userDataOverride = process.env['TABLETOP_USER_DATA'];
if (userDataOverride) app.setPath('userData', userDataOverride);
// E2E only (ignored in the packaged app): CI machines have one screen, so let
// the fullscreen-size test put the player window on the DM's display.
const allowDmDisplay = !app.isPackaged && process.env['TABLETOP_E2E_ALLOW_DM_DISPLAY'] === '1';

function loadPage(win: BrowserWindow, page: 'dm' | 'player'): void {
  if (isDev) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/${page}/index.html`);
  } else {
    void win.loadFile(join(import.meta.dirname, `../renderer/${page}/index.html`));
  }
}

function createDmWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Tabletop Engine — DM',
    backgroundColor: '#14110f',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/dm.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  hardenWebContents(win.webContents);
  win.once('ready-to-show', () => win.show());
  loadPage(win, 'dm');
  return win;
}

/** Adapts Electron's `screen` (which passes event arguments we don't need). */
function screenAdapter(): ScreenLike {
  const on = (e: ScreenEvent, l: () => void) => {
    if (e === 'display-added') screen.on(e, l);
    else if (e === 'display-removed') screen.on(e, l);
    else screen.on(e, l);
  };
  const off = (e: ScreenEvent, l: () => void) => {
    if (e === 'display-added') screen.off(e, l);
    else if (e === 'display-removed') screen.off(e, l);
    else screen.off(e, l);
  };
  return {
    getAllDisplays: () => screen.getAllDisplays(),
    getPrimaryDisplay: () => screen.getPrimaryDisplay(),
    on,
    off,
  };
}

function start(): void {
  // No storage yet (roadmap 1.6): every launch starts with an empty campaign.
  const engine = new Engine(createCampaignState({ id: 'unsaved', name: 'Untitled campaign' }));
  const dm = createDmWindow();
  const settingsFile = settingsPath(app.getPath('userData'));

  const sendToDm = (channel: 'engine:snapshot' | 'displays:state', data: unknown) => {
    if (!dm.isDestroyed()) dm.webContents.send(channel, data);
  };

  const displays = new DisplayManager({
    screen: screenAdapter(),
    createWindow: (spec, events) =>
      createPlayerWindow(spec, events, {
        preload: join(import.meta.dirname, '../preload/player.cjs'),
        allowDevTools: !app.isPackaged,
        load: (win) => loadPage(win, 'player'),
        onShown: () => {
          // Keep keyboard focus on the DM window.
          if (!dm.isDestroyed() && spec.mode === 'fullscreen') dm.focus();
        },
      }),
    getDmDisplayId: () => (dm.isDestroyed() ? null : screen.getDisplayMatching(dm.getBounds()).id),
    initial: loadPlayerSettings(settingsFile),
    save: (s) => {
      try {
        savePlayerSettings(settingsFile, s);
      } catch (err) {
        console.error('could not save settings', err);
      }
    },
    onChange: (state) => sendToDm('displays:state', state),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    allowDmDisplay,
  });

  engine.onDmSnapshot((s) => sendToDm('engine:snapshot', s));
  engine.onPlayerPayload((p) => displays.sendToPlayer('player:payload', p));

  // --- IPC: every handler checks which window is calling. ---
  const fromDm = (e: IpcMainInvokeEvent) => {
    if (dm.isDestroyed() || e.sender.id !== dm.webContents.id) {
      throw new Error('not allowed from this window');
    }
  };
  const handleDm = (channel: DmInvokeChannel, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args: unknown[]) => {
      fromDm(e);
      return fn(...args);
    });
  handleDm('engine:getSnapshot', () => engine.snapshot());
  handleDm('engine:execute', (cmd) => engine.execute(cmd));
  handleDm('engine:undo', () => engine.undo());
  handleDm('engine:redo', () => engine.redo());
  handleDm('engine:publish', () => engine.publish());
  handleDm('displays:getState', () => displays.getState());
  handleDm('displays:select', (id) => {
    if (id !== null && typeof id !== 'number')
      throw new Error('display id must be a number or null');
    return displays.select(id);
  });
  handleDm('displays:setSimulation', (on) => displays.setSimulation(on === true));
  handleDm('displays:reopenPlayer', () => displays.reopen());

  const playerHello: PlayerInvokeChannel = 'player:hello';
  ipcMain.handle(playerHello, (e): PlayerHello => {
    if (!displays.isPlayerSender(e.sender.id)) throw new Error('not the player window');
    return { payload: engine.playerPayload, outputInfo: displays.outputInfo() };
  });

  const playerMeasured: PlayerSendChannel = 'player:measured';
  ipcMain.on(playerMeasured, (e, size: unknown) => {
    if (!displays.isPlayerSender(e.sender.id) || !isValidMeasurement(size)) return;
    if (process.env['DBG_VARIANT']) return;
    displays.reportMeasured(e.sender.id, size);
  });

  for (const ev of ['moved', 'move'] as const) dm.on(ev as 'move', () => displays.dmWindowMoved());
  dm.on('closed', () => {
    displays.dispose();
    app.quit();
  });
  dm.webContents.once('did-finish-load', () => displays.start());
}

void app.whenReady().then(start);

app.on('window-all-closed', () => app.quit());
