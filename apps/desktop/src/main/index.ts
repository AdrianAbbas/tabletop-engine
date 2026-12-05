import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  screen,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { createCampaignState, NameSchema, OutputGeometrySchema } from '@tabletop/core';
import { z } from 'zod';
import type {
  BenchmarkMeasurement,
  BenchmarkOutcome,
  BenchmarkRequest,
  DmInvokeChannel,
  MapImport,
  PlayerHello,
  PlayerInvokeChannel,
  PlayerSendChannel,
} from '../shared/api';
import { ASSET_SCHEME, AssetStore, assetUrl, type ImportedAsset } from './asset-store';
import {
  BENCHMARK_DURATION_MS,
  BENCHMARK_VIDEO,
  BENCHMARK_WARMUP_MS,
  buildReport,
  saveReport,
  systemBasics,
  type SystemInfo,
} from './benchmark';
import { CalibrationStore, calibrationPath, fileIo } from './calibration-store';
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
// E2E only: a shorter benchmark and a throw-away results folder.
const e2eBenchmarkMs = app.isPackaged ? NaN : Number(process.env['TABLETOP_E2E_BENCHMARK_MS']);
const e2eBenchmarkDir = app.isPackaged ? undefined : process.env['TABLETOP_E2E_BENCHMARK_DIR'];
// E2E only: pretend every display refreshes at this rate (checks the frame cap).
const e2eRefreshHz = app.isPackaged ? NaN : Number(process.env['TABLETOP_E2E_REFRESH_HZ']);

/** Files shipped with the app: sample maps and the benchmark video. */
const resourcesDir = app.isPackaged
  ? process.resourcesPath
  : join(import.meta.dirname, '../../resources');
const SAMPLES = {
  image: join(resourcesDir, 'samples', 'sample-dungeon.jpg'),
  video: join(resourcesDir, 'samples', 'sample-water-loop.webm'),
};

// Map files are served to both windows from a custom scheme (see asset-store.ts).
protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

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

/** What the wizard may show on the player output (validated: it comes from the DM renderer). */
const Vec2 = z.strictObject({ x: z.number().finite(), y: z.number().finite() });
const OverlaySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('square'),
    sizeMm: z.number().positive().max(5000),
    centerMm: Vec2,
    label: z.string().max(200),
  }),
  z.strictObject({
    kind: z.literal('corners'),
    gridMm: z.number().positive().max(1000),
    selected: z.number().int().min(0).max(3).nullable(),
  }),
  z.strictObject({
    kind: z.literal('check'),
    gridMm: z.number().positive().max(1000),
    squares: z.number().int().min(1).max(100),
    label: z.string().max(200),
  }),
]);
const CalibrationPreviewSchema = z.strictObject({
  geometry: OutputGeometrySchema,
  overlay: OverlaySchema.nullable(),
});

function toMapImport(a: ImportedAsset): MapImport {
  return { ...a, url: assetUrl(a.asset) };
}

async function start(): Promise<void> {
  const assets = new AssetStore(join(app.getPath('userData'), 'session-assets'), {
    [BENCHMARK_VIDEO]: join(resourcesDir, 'benchmark', BENCHMARK_VIDEO),
  });
  await assets.init();
  protocol.handle(ASSET_SCHEME, (req) =>
    assets.serve(req.url, req.method, req.headers.get('range')),
  );

  // No storage yet (roadmap 1.6): every launch starts with an empty campaign.
  const engine = new Engine(createCampaignState({ id: 'unsaved', name: 'Untitled campaign' }));
  const dm = createDmWindow();
  const settingsFile = settingsPath(app.getPath('userData'));
  const calibrations = new CalibrationStore(fileIo(calibrationPath(app.getPath('userData'))));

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
    refreshHzOverride: Number.isFinite(e2eRefreshHz) ? e2eRefreshHz : undefined,
    calibrations,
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
  handleDm('engine:setAutoPublishFog', (on) => engine.setAutoPublishFog(on === true));
  handleDm('displays:getState', () => displays.getState());
  handleDm('displays:select', (id) => {
    if (id !== null && typeof id !== 'number')
      throw new Error('display id must be a number or null');
    return displays.select(id);
  });
  handleDm('displays:setSimulation', (on) => displays.setSimulation(on === true));
  handleDm('displays:reopenPlayer', () => displays.reopen());
  handleDm('displays:setTestPattern', (on) => displays.setTestPattern(on === true));

  handleDm('maps:importFile', async () => {
    const picked = await dialog.showOpenDialog(dm, {
      title: 'Add map',
      properties: ['openFile'],
      filters: [
        {
          name: 'Maps (images and videos)',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'],
        },
      ],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    return toMapImport(await assets.importFile(picked.filePaths[0]!));
  });
  handleDm('maps:importSample', async (which) => {
    if (which !== 'image' && which !== 'video') throw new Error('unknown sample map');
    return toMapImport(await assets.importFile(SAMPLES[which]));
  });

  // --- Benchmark: runs in the player window, results saved next to the DM's documents.
  let benchmarkRunning = false;
  let benchmarkDone: ((m: BenchmarkMeasurement) => void) | null = null;
  handleDm('benchmark:run', async (): Promise<BenchmarkOutcome> => {
    if (benchmarkRunning) throw new Error('the benchmark is already running');
    const info = displays.outputInfo();
    if (!displays.hasPlayerWindow() || !info) {
      throw new Error(
        'Open the player window first: choose the table display (or turn on simulation mode).',
      );
    }
    benchmarkRunning = true;
    try {
      const durationMs = Number.isFinite(e2eBenchmarkMs) ? e2eBenchmarkMs : BENCHMARK_DURATION_MS;
      const warmupMs = Number.isFinite(e2eBenchmarkMs) ? 200 : BENCHMARK_WARMUP_MS;
      const request: BenchmarkRequest = {
        videoUrl: assetUrl(BENCHMARK_VIDEO, 'builtin'),
        durationMs,
        warmupMs,
      };
      const startedAt = new Date();
      const result = new Promise<BenchmarkMeasurement>((resolve, reject) => {
        benchmarkDone = resolve;
        setTimeout(
          () => reject(new Error('the player window did not finish the benchmark')),
          durationMs + warmupMs + 60_000,
        );
      });
      displays.sendToPlayer('player:benchmark', request);
      const measurement = await result;
      if (!measurement.ok) throw new Error(measurement.error ?? 'the benchmark failed');
      const report = buildReport(measurement, info, await systemInfo(info), startedAt, new Date());
      const dir =
        e2eBenchmarkDir ?? join(app.getPath('documents'), 'Tabletop Engine', 'benchmarks');
      const file = await saveReport(dir, report);
      return {
        file,
        fpsMedian: report.frames.fpsMedian,
        fps1Low: report.frames.fps1Low,
        passed: report.verdict.passed,
      };
    } finally {
      benchmarkRunning = false;
      benchmarkDone = null;
    }
  });
  // --- Output calibration (roadmap 1.4): profiles in calibration.json, wizard preview.
  handleDm('calibration:preview', (p) => {
    if (p === null) return displays.previewCalibration(null);
    const preview = CalibrationPreviewSchema.parse(p);
    return displays.previewCalibration(preview);
  });
  handleDm('calibration:save', (name, geometry) => {
    const display = displays.calibrationDisplay();
    if (!display) throw new Error('Choose the table display first.');
    calibrations.save({
      name: NameSchema.parse(name),
      display,
      geometry: OutputGeometrySchema.parse(geometry),
    });
    displays.calibrationChanged();
    return displays.getState();
  });
  handleDm('calibration:select', (id) => {
    const display = displays.calibrationDisplay();
    if (!display) throw new Error('Choose the table display first.');
    if (id !== null && typeof id !== 'string') throw new Error('bad calibration id');
    calibrations.setForDisplay(display, id);
    displays.calibrationChanged();
    return displays.getState();
  });
  handleDm('calibration:delete', (id) => {
    if (typeof id !== 'string') throw new Error('bad calibration id');
    calibrations.delete(id);
    displays.calibrationChanged();
    return displays.getState();
  });

  handleDm('benchmark:showFile', (file) => {
    if (typeof file === 'string') shell.showItemInFolder(file);
  });

  async function systemInfo(
    info: NonNullable<ReturnType<typeof displays.outputInfo>>,
  ): Promise<SystemInfo> {
    const gpu = (await app.getGPUInfo('complete').catch(() => null)) as {
      gpuDevice?: unknown;
    } | null;
    const selected = displays.getState().status;
    const d =
      selected.kind === 'fullscreen'
        ? screen.getAllDisplays().find((x) => x.id === selected.display.id)
        : undefined;
    return {
      appVersion: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      ...systemBasics(),
      gpuDevices: gpu?.gpuDevice ?? null,
      gpuFeatureStatus: app.getGPUFeatureStatus(),
      display:
        info.mode === 'fullscreen'
          ? {
              name: info.displayName,
              refreshHz: d?.displayFrequency ?? null,
              scaleFactor: info.scaleFactor,
            }
          : null,
    };
  }

  const playerHello: PlayerInvokeChannel = 'player:hello';
  ipcMain.handle(playerHello, (e): PlayerHello => {
    if (!displays.isPlayerSender(e.sender.id)) throw new Error('not the player window');
    return { payload: engine.playerPayload, outputInfo: displays.outputInfo() };
  });

  const playerMeasured: PlayerSendChannel = 'player:measured';
  ipcMain.on(playerMeasured, (e, size: unknown) => {
    if (!displays.isPlayerSender(e.sender.id) || !isValidMeasurement(size)) return;
    displays.reportMeasured(e.sender.id, size);
  });

  const playerBenchmarkResult: PlayerSendChannel = 'player:benchmarkResult';
  ipcMain.on(playerBenchmarkResult, (e, m: BenchmarkMeasurement) => {
    if (!displays.isPlayerSender(e.sender.id) || !benchmarkDone) return;
    if (typeof m !== 'object' || m === null || !Array.isArray(m.frameTimesMs)) return;
    benchmarkDone(m);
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
