import type { Fog, FogOperation, PlayerPayload } from '@tabletop/core';
import { isIdentityWarp } from '@tabletop/core';
import {
  coverSize,
  fitRect,
  PIXI_VERSION,
  TableRenderer,
  type RenderScene,
} from '@tabletop/renderer';
import type { BenchmarkMeasurement, BenchmarkRequest, OutputInfo } from '../shared/api';
import { drawTestPattern, type PixelSize } from './test-pattern';

/**
 * The player output. Draws the published payload with the shared PixiJS
 * renderer, or (DM toggle) the setup test pattern, or the benchmark scene.
 * It only ever receives the filtered player payload (roadmap 1.2).
 */
const output = document.getElementById('output') as HTMLDivElement;
const stage = document.getElementById('stage') as HTMLDivElement;
const pattern = document.getElementById('pattern') as HTMLCanvasElement;
const message = document.getElementById('message') as HTMLParagraphElement;

let info: OutputInfo | null = null;
let payload: PlayerPayload | null = null;
/** The output's exact size in device pixels, as laid out by the browser. */
let measured: PixelSize = fallbackSize();
let reported = '';
let renderer: TableRenderer | null = null;
let benchmark: { scene: RenderScene } | null = null;
const mapErrors = new Map<string, string>();

function fallbackSize(): PixelSize {
  const dpr = window.devicePixelRatio || 1;
  return {
    widthPx: Math.round(output.clientWidth * dpr),
    heightPx: Math.round(output.clientHeight * dpr),
  };
}

function cssSize() {
  const dpr = window.devicePixelRatio || 1;
  return { width: measured.widthPx / dpr, height: measured.heightPx / dpr, dpr };
}

let creating: Promise<TableRenderer | null> | null = null;

/** Starts the renderer once (it is async); every caller gets the same one. */
function ensureRenderer(): Promise<TableRenderer | null> {
  creating ??= createRenderer();
  return creating;
}

async function createRenderer(): Promise<TableRenderer | null> {
  const { width, height, dpr } = cssSize();
  try {
    renderer = await TableRenderer.create({
      container: stage,
      width,
      height,
      resolution: dpr,
      maxFps: info?.refreshHz ?? 60,
      onFrame: (n) => (output.dataset['renders'] = String(n)),
      assetUrl: (asset) =>
        asset.startsWith('tabletop-asset://')
          ? asset
          : `tabletop-asset://session/${encodeURIComponent(asset)}`,
      onMapError: (id, msg) => {
        mapErrors.set(id, msg);
        updateDataset();
      },
    });
  } catch (e) {
    message.hidden = false;
    message.textContent = `The map display could not start (${e instanceof Error ? e.message : String(e)}). Is the graphics driver up to date?`;
  }
  return renderer;
}

function sceneFromPayload(): RenderScene | null {
  const s = payload?.scene;
  if (!s) return null;
  return {
    backgroundColor: s.backgroundColor,
    layers: s.layers,
    maps: s.maps,
    grid: s.grid,
    fog: s.fog,
  };
}

/**
 * Fullscreen: table-mm through the display's calibration (scale + rotation;
 * the renderer adds warp + mirror). Simulation: the whole table area, scaled
 * to fit the window, without calibration.
 */
function playerView() {
  const { width, height, dpr } = cssSize();
  if (info?.mode === 'fullscreen') {
    const g = info.geometry;
    return { centerMm: { x: 0, y: 0 }, pxPerMm: g.pxPerMm / dpr, rotationDeg: g.rotationDeg };
  }
  return fitRect(
    { center: { x: 0, y: 0 }, ...(info?.tableMm ?? DEFAULT_AREA) },
    { width, height },
    0,
    0,
  );
}
const DEFAULT_AREA = { width: 508, height: 285.75 };

function applyCalibration(r: TableRenderer) {
  if (info?.mode === 'fullscreen') {
    // The benchmark goes through the same warp/mirror as the map (realistic cost), without a pattern.
    const g = info.geometry;
    r.setOutputCalibration(g.mirror, isIdentityWarp(g) ? null : g.corners);
    r.setOverlay(benchmark ? null : info.overlay);
  } else {
    r.setOutputCalibration(false, null);
    r.setOverlay(null);
  }
}

function showPattern(): boolean {
  return !benchmark && (info?.testPattern ?? false);
}

function render() {
  const patternOn = showPattern();
  pattern.hidden = !patternOn;
  stage.style.visibility = patternOn ? 'hidden' : 'visible';
  const { lines, sizeOk } = drawTestPattern(pattern, info, measured, patternOn);
  if (renderer) {
    const { width, height, dpr } = cssSize();
    if (renderer.size.width !== width || renderer.size.height !== height) {
      renderer.resize(width, height, dpr);
    }
    renderer.setView(playerView());
    applyCalibration(renderer);
    if (!benchmark) renderer.setScene(sceneFromPayload());
    // In step with the display's refresh rate; only the benchmark runs uncapped.
    renderer.setMaxFps(benchmark ? null : (info?.refreshHz ?? null) || 60);
    renderer.setPaused(patternOn);
  } else if (!patternOn) {
    void ensureRenderer().then((r) => r && render());
  }
  // For automated tests (not visible).
  output.dataset['label'] = lines.join(' | ');
  output.dataset['measured'] = `${measured.widthPx}x${measured.heightPx}`;
  output.dataset['sizeOk'] = sizeOk === null ? 'unknown' : String(sizeOk);
  output.dataset['revision'] = String(payload?.revision ?? -1);
  const geometry = info?.mode === 'fullscreen' ? info.geometry : null;
  output.dataset['pxPerMm'] = geometry ? String(geometry.pxPerMm) : '';
  output.dataset['calibration'] =
    info?.mode === 'fullscreen' ? (info.calibrationName ?? 'none') : 'simulation';
  output.dataset['overlay'] = (info?.mode === 'fullscreen' && info.overlay?.kind) || '';
  output.dataset['warped'] = String(geometry ? !isIdentityWarp(geometry) : false);
  output.dataset['mirror'] = String(geometry?.mirror ?? false);
  output.dataset['mode'] = benchmark ? 'benchmark' : patternOn ? 'test-pattern' : 'map';
  updateDataset();

  const key = `${measured.widthPx}x${measured.heightPx}@${window.devicePixelRatio}`;
  if (key !== reported) {
    reported = key;
    window.tabletopPlayer.reportMeasuredSize({
      ...measured,
      devicePixelRatio: window.devicePixelRatio || 1,
    });
  }
}

function updateDataset() {
  const stats = renderer?.stats();
  output.dataset['loadedMaps'] = String(stats?.loadedMaps ?? 0);
  output.dataset['videoLoops'] = String(
    Object.values(stats?.videoLoops ?? {}).reduce((n, s) => n + s.loops, 0),
  );
  const gaps = Object.values(stats?.videoLoops ?? {})
    .map((s) => s.maxGapMs)
    .filter((g): g is number => g !== null);
  output.dataset['videoMaxLoopGapMs'] = gaps.length ? String(Math.round(Math.max(...gaps))) : '';
  output.dataset['mapErrors'] = [...mapErrors.values()].join(' | ');
  output.dataset['maxFps'] = String(stats?.maxFps ?? 'uncapped');
  output.dataset['animating'] = String(stats?.animating ?? false);
  output.dataset['renderErrors'] = stats?.renderErrors
    ? `${stats.renderErrors}: ${stats.lastRenderError ?? ''}`
    : '';
}
setInterval(updateDataset, 250);

/**
 * Benchmark fog (roadmap 1.3/1.5): the table starts hidden, with rooms
 * revealed as rectangles, circles and polygons and corridors painted with the
 * brush, so fog tiles cover the whole output. Fixed (no randomness) so runs
 * are comparable.
 */
function benchmarkFog(table: { width: number; height: number }): Fog {
  const ops: FogOperation[] = [];
  const w = table.width;
  const h = table.height;
  let n = 0;
  const id = () => `bench-fog-${n++}`;
  for (let i = 0; i < 6; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / 6;
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'rect', minMm: { x: x - 40, y: -h / 4 - 30 }, widthMm: 80, heightMm: 60 },
    });
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'circle', centerMm: { x, y: h / 4 }, radiusMm: 35 },
    });
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: {
        kind: 'polygon',
        pointsMm: [
          { x: x - 30, y: -15 },
          { x: x + 30, y: -25 },
          { x: x + 20, y: 25 },
          { x: x - 25, y: 15 },
        ],
      },
    });
  }
  const corridor = (y: number) =>
    Array.from({ length: 60 }, (_, k) => ({
      x: -w / 2 + (w * k) / 59,
      y: y + Math.sin(k / 4) * 12,
    }));
  for (const y of [-h / 4, 0, h / 4]) {
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'stroke', pointsMm: corridor(y), radiusMm: 9 },
    });
  }
  // Some re-fogged spots.
  for (let i = 0; i < 4; i++) {
    ops.push({
      id: id(),
      mode: 'hide',
      shape: { kind: 'circle', centerMm: { x: -w / 3 + (i * w) / 4.5, y: 0 }, radiusMm: 12 },
    });
  }
  return { enabled: true, initial: 'hidden', operations: ops };
}

/**
 * The live brush stroke of the benchmark: one new point per frame, a
 * 1-inch-wide reveal brush wandering over the table, like a DM painting
 * (the most expensive fog work: rasterising + uploading each frame).
 */
function benchmarkBrush(frame: number, table: { width: number; height: number }): FogOperation {
  const STROKE_POINTS = 240;
  const stroke = Math.floor(frame / STROKE_POINTS);
  const count = (frame % STROKE_POINTS) + 1;
  const points = Array.from({ length: count }, (_, k) => {
    const t = (k / STROKE_POINTS) * Math.PI * 2;
    return {
      x: Math.sin(t + stroke) * table.width * 0.4,
      y: Math.sin(t * 2 + stroke * 0.7) * table.height * 0.35,
    };
  });
  return {
    id: `bench-brush-${stroke}`,
    mode: stroke % 2 === 0 ? 'reveal' : 'hide',
    shape: { kind: 'stroke', pointsMm: points, radiusMm: 12.7 },
  };
}

// --- Benchmark (roadmap 1.3 + 1.5): fixed 4K video + grid + fog (painted live), frame times over N seconds.
async function runBenchmark(req: BenchmarkRequest): Promise<BenchmarkMeasurement> {
  const r = await ensureRenderer();
  const { width, height, dpr } = cssSize();
  const fail = (error: string): BenchmarkMeasurement => ({
    ok: false,
    error,
    frameTimesMs: [],
    video: null,
    fog: null,
    output: { cssWidth: width, cssHeight: height, devicePixelRatio: dpr, ...measured },
    gpu: r?.gpuDescription() ?? null,
    pixiVersion: PIXI_VERSION,
  });
  if (!r) return fail('the map display could not start (no WebGL?)');
  const table = info?.tableMm ?? { width: 508, height: 285.75 };
  const size = coverSize({ width: 3840, height: 2160 }, table);
  const scene: RenderScene = {
    backgroundColor: '#000000',
    layers: {
      background: { visible: true, opacity: 1 },
      map: { visible: true, opacity: 1 },
      foreground: { visible: true, opacity: 1 },
    },
    maps: [
      {
        id: 'benchmark-video',
        layer: 'map',
        media: 'video',
        asset: req.videoUrl,
        centerMm: { x: 0, y: 0 },
        widthMm: size.width,
        heightMm: size.height,
        rotationDeg: 0,
        opacity: 1,
        loop: true,
      },
    ],
    grid: {
      type: 'square',
      sizeMm: 25.4,
      originMm: { x: 0, y: 0 },
      color: '#000000',
      opacity: 0.6,
      lineWidthMm: 0.5,
    },
    fog: benchmarkFog(table),
  };
  benchmark = { scene };
  mapErrors.delete('benchmark-video');
  r.setScene(null);
  r.setScene(scene);
  render();
  try {
    // Wait for the video to load (up to 30 s).
    const t0 = performance.now();
    while (r.stats().loadedMaps < 1) {
      const err = mapErrors.get('benchmark-video');
      if (err) return fail(`the benchmark video could not play: ${err}`);
      if (performance.now() - t0 > 30_000) return fail('the benchmark video did not load');
      await new Promise((res) => setTimeout(res, 100));
    }
    await new Promise((res) => setTimeout(res, req.warmupMs));
    const before = r.stats().videoQuality['benchmark-video'];
    const frameTimesMs: number[] = [];
    let brushPoints = 0;
    await new Promise<void>((resolve) => {
      let last: number | null = null;
      const end = performance.now() + req.durationMs;
      const tick = (now: number) => {
        if (last !== null) frameTimesMs.push(now - last);
        last = now;
        // The DM painting fog: one more brush point every frame.
        r.setFogPreview(benchmarkBrush(brushPoints++, table));
        if (now >= end) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const stats = r.stats();
    const q = stats.videoQuality['benchmark-video'];
    const loop = stats.videoLoops['benchmark-video'];
    return {
      ok: true,
      frameTimesMs,
      video: q
        ? {
            widthPx: q.widthPx,
            heightPx: q.heightPx,
            loops: loop?.loops ?? 0,
            maxLoopGapMs: loop?.maxGapMs ?? null,
            frameMs: loop?.frameMs ?? null,
            droppedFrames: q.droppedFrames - (before?.droppedFrames ?? 0),
            totalFrames: q.totalFrames - (before?.totalFrames ?? 0),
          }
        : null,
      fog: {
        operations: scene.fog.operations.length,
        tiles: stats.fogTiles,
        brushPointsPainted: brushPoints,
      },
      output: { cssWidth: width, cssHeight: height, devicePixelRatio: dpr, ...measured },
      gpu: r.gpuDescription(),
      pixiVersion: PIXI_VERSION,
    };
  } finally {
    benchmark = null;
    r.setFogPreview(null);
    r.setScene(null);
    mapErrors.delete('benchmark-video');
    render();
  }
}

window.tabletopPlayer.onOutputInfo((i) => {
  info = i;
  document.title =
    i.mode === 'simulation' ? 'Tabletop Engine — Player (simulation)' : 'Tabletop Engine — Player';
  render();
});
window.tabletopPlayer.onPayload((p) => {
  payload = p;
  for (const id of mapErrors.keys()) {
    if (!p.scene?.maps.some((m) => m.id === id)) mapErrors.delete(id);
  }
  render();
});
window.tabletopPlayer.onBenchmark((req) => {
  void runBenchmark(req).then(
    (m) => window.tabletopPlayer.reportBenchmark(m),
    (e: unknown) =>
      window.tabletopPlayer.reportBenchmark({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
        frameTimesMs: [],
        video: null,
        fog: null,
        output: { cssWidth: 0, cssHeight: 0, devicePixelRatio: 1, ...measured },
        gpu: null,
        pixiVersion: PIXI_VERSION,
      }),
  );
});

const observer = new ResizeObserver((entries) => {
  const box = entries[0]?.devicePixelContentBoxSize?.[0];
  // devicePixelContentBoxSize is the exact number of device pixels the output
  // covers (no rounding of CSS px × scale), so it is what we compare.
  measured = box
    ? { widthPx: Math.round(box.inlineSize), heightPx: Math.round(box.blockSize) }
    : fallbackSize();
  render();
});
try {
  observer.observe(output, { box: 'device-pixel-content-box' });
} catch {
  observer.observe(output);
}
render();
