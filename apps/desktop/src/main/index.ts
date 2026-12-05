import { rmSync } from 'node:fs';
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
import { CampaignManager } from './storage/campaign-manager';
import { zipKind } from './storage/campaign-zip';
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
if (userDataOverride) {
  app.setPath('userData', userDataOverride);
  // Tests never write campaigns into the real Documents folder.
  app.setPath('documents', join(userDataOverride, 'Documents'));
}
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
  const assets = new AssetStore({
    [BENCHMARK_VIDEO]: join(resourcesDir, 'benchmark', BENCHMARK_VIDEO),
  });
  // Before 1.6, imports went to a temporary folder (cleared every launch); it is no longer used.
  rmSync(join(app.getPath('userData'), 'session-assets'), { recursive: true, force: true });
  protocol.handle(ASSET_SCHEME, (req) =>
    assets.serve(req.url, req.method, req.headers.get('range')),
  );

  // Empty until the campaign manager has opened the last campaign (or made a first one).
  const engine = new Engine(createCampaignState({ id: 'loading', name: 'Loading…' }));
  const dm = createDmWindow();
  const settingsFile = settingsPath(app.getPath('userData'));
  const calibrations = new CalibrationStore(fileIo(calibrationPath(app.getPath('userData'))));

  const sendToDm = (
    channel: 'engine:snapshot' | 'displays:state' | 'campaign:info',
    data: unknown,
  ) => {
    if (!dm.isDestroyed()) dm.webContents.send(channel, data);
  };

  const campaigns = new CampaignManager({
    engine,
    assets,
    recentsFile: join(app.getPath('userData'), 'campaigns.json'),
    campaignsRoot: join(app.getPath('documents'), 'Tabletop Engine', 'Campaigns'),
    onInfo: (info) => sendToDm('campaign:info', info),
  });
  const campaignStarted = campaigns.start().catch((e: unknown) => {
    console.error('could not open or create a campaign', e);
  });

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

  // Player preload list (ADR 0013): sent only when it changes.
  let lastPreload = '';
  const sendPreload = () => {
    const list = engine.playerPreload();
    const key = JSON.stringify(list);
    if (key === lastPreload) return;
    lastPreload = key;
    displays.sendToPlayer('player:preload', list);
  };
  engine.onDmSnapshot((s) => {
    sendToDm('engine:snapshot', s);
    sendPreload();
  });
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
  handleDm('engine:getSnapshot', async () => {
    await campaignStarted;
    return engine.snapshot();
  });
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

  // --- Campaigns (roadmap 1.6).
  const zipFilter = [{ name: 'Tabletop Engine zip', extensions: ['zip'] }];
  const safeFileName = (name: string) =>
    // eslint-disable-next-line no-control-regex -- control characters are invalid in file names
    name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim() || 'export';
  handleDm('campaign:getInfo', async () => {
    await campaignStarted;
    return campaigns.info();
  });
  handleDm('campaign:create', (name, parentDir) => {
    const n = NameSchema.parse(name);
    if (parentDir !== null && typeof parentDir !== 'string') throw new Error('bad folder');
    return campaigns.create(n, parentDir);
  });
  handleDm('campaign:chooseParentFolder', async () => {
    const r = await dialog.showOpenDialog(dm, {
      title: 'Where should the new campaign go?',
      defaultPath: campaigns.campaignsRoot,
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  handleDm('campaign:open', async (dir) => {
    if (typeof dir === 'string') {
      // Only folders from the recent list can be opened without the dialog.
      if (!campaigns.isRecent(dir)) throw new Error('not a recent campaign');
      return campaigns.open(dir);
    }
    const r = await dialog.showOpenDialog(dm, {
      title: 'Open campaign (choose its folder)',
      defaultPath: campaigns.campaignsRoot,
      properties: ['openDirectory'],
    });
    const picked = r.canceled ? null : (r.filePaths[0] ?? null);
    return picked ? campaigns.open(picked) : campaigns.info();
  });
  const saveZip = async (title: string, name: string) => {
    const r = await dialog.showSaveDialog(dm, {
      title,
      defaultPath: join(app.getPath('documents'), `${safeFileName(name)}.zip`),
      filters: zipFilter,
    });
    return r.canceled ? null : (r.filePath ?? null);
  };
  const openZip = async (title: string) => {
    const r = await dialog.showOpenDialog(dm, {
      title,
      defaultPath: app.getPath('documents'),
      properties: ['openFile'],
      filters: zipFilter,
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  };
  handleDm('campaign:exportZip', async () => {
    const file = await saveZip('Export campaign', engine.state.campaign.name);
    if (!file) return null;
    return { file, ...(await campaigns.exportCampaign(file)) };
  });
  handleDm('campaign:importZip', async () => {
    const file = await openZip('Import campaign (.zip)');
    if (!file) return null;
    if ((await zipKind(file)) === 'scene') {
      throw new Error('That zip is a single scene: use "Import scene…" in the Scenes panel.');
    }
    return campaigns.importCampaign(file);
  });
  handleDm('campaign:exportScene', async (sceneId) => {
    if (typeof sceneId !== 'string') throw new Error('bad scene id');
    const scene = engine.state.scenes[sceneId];
    if (!scene) throw new Error('no such scene');
    const file = await saveZip('Export scene', scene.name);
    if (!file) return null;
    return { file, ...(await campaigns.exportScene(sceneId, file)) };
  });
  handleDm('campaign:importScene', async () => {
    const file = await openZip('Import scene (.zip)');
    if (!file) return null;
    if ((await zipKind(file)) === 'campaign') {
      throw new Error('That zip is a whole campaign: use "Import campaign…" at the top.');
    }
    const scene = await campaigns.readSceneZip(file);
    engine.execute({
      type: 'batch',
      label: 'Import scene',
      commands: [
        { type: 'scene.create', scene },
        { type: 'scene.setActive', sceneId: scene.id },
      ],
    });
    return scene.id;
  });
  handleDm('campaign:dismissRecovery', () => campaigns.dismissRecovery());

  // Save before quitting (the journal already holds every change; this writes the files).
  let saved = false;
  app.on('before-quit', (e) => {
    if (saved) return;
    e.preventDefault();
    void campaigns
      .close()
      .catch((err: unknown) => console.error('could not save on quit', err))
      .finally(() => {
        saved = true;
        app.quit();
      });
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
    return {
      payload: engine.playerPayload,
      outputInfo: displays.outputInfo(),
      preload: engine.playerPreload(),
    };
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

// One app at a time: two would write to the same campaign.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(start);
}

app.on('window-all-closed', () => app.quit());
