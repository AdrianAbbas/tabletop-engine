import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';
import { decodePng, near } from './png';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/maps/${name}`, import.meta.url));

/** Makes the next "Add map…" file picker return `path`. */
async function pickFile(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as never;
  }, path);
}

async function addMapFile(app: ElectronApplication, dm: Page, file: string) {
  await pickFile(app, fixture(file));
  await dm.getByRole('button', { name: 'Add map…' }).click();
  await expect(dm.getByTestId('map-list').locator('li', { hasText: file })).toBeVisible();
}

async function openSimulation(app: ElectronApplication, dm: Page) {
  await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
  return playerWindow(app);
}

const RED: [number, number, number] = [255, 0, 0];
const GREEN: [number, number, number] = [0, 255, 0];
const BLUE: [number, number, number] = [0, 0, 255];
const YELLOW: [number, number, number] = [255, 255, 0];
const BLACK: [number, number, number] = [0, 0, 0];

/**
 * The square quadrant map is fitted into the 16:9 table area, so in the
 * player window it fills a centred square of the window's height.
 */
async function expectQuadrants(player: Page) {
  const shot = decodePng(await player.screenshot());
  const { width: w, height: h } = shot;
  const left = w / 2 - h / 2;
  const at = (fx: number, fy: number) => shot.pixel(left + fx * h, fy * h);
  const report = () =>
    JSON.stringify({
      w,
      h,
      tl: at(0.25, 0.25),
      tr: at(0.75, 0.25),
      bl: at(0.25, 0.75),
      br: at(0.75, 0.75),
      out: shot.pixel(left / 2, h / 2),
    });
  expect(near(at(0.25, 0.25), RED), report()).toBe(true);
  expect(near(at(0.75, 0.25), GREEN), report()).toBe(true);
  expect(near(at(0.25, 0.75), BLUE), report()).toBe(true);
  expect(near(at(0.75, 0.75), YELLOW), report()).toBe(true);
  // Outside the map: the scene background.
  expect(near(shot.pixel(left / 2, h / 2), BLACK, 10), report()).toBe(true);
}

const FORMATS = [
  'quadrants.png',
  'quadrants.jpg',
  'quadrants.webp',
  'quadrants.gif',
  'quadrants-h264.mp4',
  'quadrants-vp9.webm',
];

for (const file of FORMATS) {
  test(`renders a ${file.replace(/^quadrants-?/, '') || file} map on the player output after Publish`, async () => {
    const data = makeUserDataDir();
    const { app, dm } = await launch(data.dir);
    try {
      const player = await openSimulation(app, dm);
      await addMapFile(app, dm, file);
      const out = player.getByTestId('player-output');
      // Nothing reaches the players before Publish.
      await expect(out).toHaveAttribute('data-revision', '0');
      await expect(dm.getByTestId('publish-status')).toHaveText(/not yet shown/);
      await dm.getByRole('button', { name: 'Publish to players' }).click();
      await expect(out).toHaveAttribute('data-revision', '1');
      await expect(out).toHaveAttribute('data-mode', 'map');
      await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 15_000 });
      await expect(out).toHaveAttribute('data-map-errors', '');
      await player.waitForTimeout(500); // let a video present frames
      await expectQuadrants(player);
      if (process.platform === 'linux') {
        await expect(player).toHaveScreenshot(`player-${file}.png`, { maxDiffPixelRatio: 0.02 });
      }
    } finally {
      await app.close();
      data.cleanup();
    }
  });
}

test('layers: hiding the layer a map is on hides it from the players', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    const player = await openSimulation(app, dm);
    await addMapFile(app, dm, 'quadrants.png');
    await dm.getByRole('combobox', { name: 'Layer of quadrants.png' }).selectOption('foreground');
    const layers = dm.getByTestId('layers');
    // These checkboxes show the engine's state, which arrives asynchronously: click, then expect.
    await layers.getByRole('checkbox', { name: 'Foreground' }).click();
    await expect(layers.getByRole('checkbox', { name: 'Foreground' })).not.toBeChecked();
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-revision', '1');
    const payload = await player.evaluate(
      () =>
        new Promise<{ scene: { maps: unknown[] } }>((resolve) => {
          const off = window.tabletopPlayer.onPayload((p) => {
            resolve(p as never);
            off();
          });
        }),
    );
    expect(payload.scene.maps).toEqual([]);
    await player.waitForTimeout(300);
    const shot = decodePng(await player.screenshot());
    expect(near(shot.pixel(shot.width / 2 - shot.height / 4, shot.height / 4), BLACK, 10)).toBe(
      true,
    );

    // Background and map layers stay visible: show it again on the map layer.
    await layers.getByRole('checkbox', { name: 'Foreground' }).click();
    await expect(layers.getByRole('checkbox', { name: 'Foreground' })).toBeChecked();
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 15_000 });
    await player.waitForTimeout(300);
    await expectQuadrants(player);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('importing an AV1 video warns (RTX 2060: no AV1 decode) but still imports it', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await addMapFile(app, dm, 'quadrants-av1.mp4');
    const warning = dm.getByTestId('import-warning');
    await expect(warning).toContainText('AV1');
    await expect(warning).toContainText('RTX 2060');
    await expect(warning).toContainText(/H\.264.*VP9/);
    await warning.getByRole('button', { name: 'OK' }).click();
    await expect(warning).toHaveCount(0);
    // A non-AV1 video gives no warning.
    await addMapFile(app, dm, 'quadrants-vp9.webm');
    await expect(dm.getByTestId('import-warning')).toHaveCount(0);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('video maps loop with two alternating copies (no seek on screen)', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    const player = await openSimulation(app, dm);
    await addMapFile(app, dm, 'quadrants-h264.mp4'); // 2 s long
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 15_000 });
    await expect(out).toHaveAttribute('data-video-loops', /^[2-9]$/, { timeout: 15_000 });
    // Time between the last frame of a pass and the first of the next. At 30 fps one
    // frame is 33 ms; CI decodes in software, so allow some slack there.
    const gap = Number(await out.getAttribute('data-video-max-loop-gap-ms'));
    console.log(`video loop: max gap at the loop point ${gap} ms`);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(250);
    await expect(out).toHaveAttribute('data-map-errors', '');
    await expectQuadrants(player);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('the sample maps are bundled and load', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    const player = await openSimulation(app, dm);
    await dm.getByRole('button', { name: 'Add sample image map' }).click();
    await dm.getByRole('button', { name: 'Add sample video map' }).click();
    const list = dm.getByTestId('map-list');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list).toContainText('sample-dungeon.jpg');
    await expect(list).toContainText('sample-water-loop.webm');
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-loaded-maps', '2', {
      timeout: 15_000,
    });
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-map-errors', '');
    // Remove one: the player keeps it until the next Publish.
    await dm.getByRole('button', { name: 'Remove sample-water-loop.webm' }).click();
    await expect(list.locator('li')).toHaveCount(1);
    await expect(dm.getByTestId('publish-status')).toHaveText(/not yet shown/);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('the test pattern can be shown instead of the map', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    const player = await openSimulation(app, dm);
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-mode', 'map');
    const toggle = dm.getByRole('checkbox', { name: /Show test pattern/ });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(out).toHaveAttribute('data-mode', 'test-pattern');
    await expect(out).toHaveAttribute('data-label', /^TEST PATTERN \| Simulation window/);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(out).toHaveAttribute('data-mode', 'map');
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('DM viewport: pan, zoom and rotate move the DM camera only', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await addMapFile(app, dm, 'quadrants.png');
    const canvas = dm.getByTestId('map-viewport').locator('.viewport-canvas');
    const view = async () =>
      JSON.parse((await canvas.getAttribute('data-view')) || 'null') as {
        centerMm: { x: number; y: number };
        pxPerMm: number;
        rotationDeg: number;
      };
    await expect(canvas).toHaveAttribute('data-view', /pxPerMm/);
    const v0 = await view();
    const box = (await canvas.boundingBox())!;
    await dm.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await dm.mouse.down();
    await dm.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 40, { steps: 4 });
    await dm.mouse.up();
    const v1 = await view();
    expect(v1.centerMm.x).toBeCloseTo(v0.centerMm.x - 100 / v0.pxPerMm, 3);
    expect(v1.centerMm.y).toBeCloseTo(v0.centerMm.y - 40 / v0.pxPerMm, 3);
    await dm.mouse.wheel(0, -300);
    await expect.poll(async () => (await view()).pxPerMm).toBeGreaterThan(v1.pxPerMm);
    await dm.getByRole('button', { name: /Rotate right/ }).click();
    await expect.poll(async () => (await view()).rotationDeg).toBe(15);
    await dm.getByRole('button', { name: /Rotate left/ }).click();
    await dm.getByRole('button', { name: /Rotate left/ }).click();
    await expect.poll(async () => (await view()).rotationDeg).toBe(345);
    await dm.getByRole('button', { name: 'Fit table' }).click();
    await expect.poll(async () => (await view()).rotationDeg).toBe(0);
    // The camera is not scene data: nothing to publish because of it.
    const snap = await dm.evaluate(() => window.tabletop.engine.getSnapshot());
    const scene = Object.values(snap.state.scenes)[0]!;
    expect(scene.maps[0]!.rotationDeg).toBe(0);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('benchmark: runs the 4K scene on the player output and saves the results file', async () => {
  const data = makeUserDataDir();
  const out = mkdtempSync(join(tmpdir(), 'tabletop-bench-'));
  const { app, dm } = await launch(data.dir, {
    env: { TABLETOP_E2E_BENCHMARK_MS: '1500', TABLETOP_E2E_BENCHMARK_DIR: out },
  });
  try {
    const run = dm.getByRole('button', { name: /Run benchmark/ });
    await expect(run).toBeDisabled(); // no player window yet
    const player = await openSimulation(app, dm);
    await run.click();
    // The Windows runner can take several seconds to start the 4K video.
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-mode', 'benchmark', {
      timeout: 20_000,
    });
    const result = dm.getByTestId('benchmark-result');
    await expect(result).toContainText('Median', { timeout: 45_000 });
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-mode', 'map');
    const files = readdirSync(out);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^benchmark-.*\.json$/);
    const report = JSON.parse(readFileSync(join(out, files[0]!), 'utf8'));
    expect(report.kind).toBe('tabletop-engine-benchmark');
    expect(report.frames.frames).toBeGreaterThan(5);
    expect(report.video).toMatchObject({ widthPx: 3840, heightPx: 2160 });
    // Step 1.5: fog in the scene, with a brush stroke painted live during the run.
    expect(report.scene).toMatch(/fog of war/);
    expect(report.fog.operations).toBeGreaterThan(10);
    expect(report.fog.tiles).toBeGreaterThan(0);
    // The benchmark's 4K video is not kept loaded afterwards.
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-cached-maps', '0');
    expect(report.fog.brushPointsPainted).toBeGreaterThan(5);
    expect(report.verdict.note).toMatch(/simulation window/);
    expect(report.system.cpuCores).toBeGreaterThan(0);
    await expect(result).toContainText(files[0]!);
  } finally {
    await app.close();
    data.cleanup();
    rmSync(out, { recursive: true, force: true });
  }
});
