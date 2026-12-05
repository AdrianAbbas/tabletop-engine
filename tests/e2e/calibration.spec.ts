import { fileURLToPath } from 'node:url';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';
import { decodePng, type Image } from './png';

/**
 * Step 1.4: grid on the player output, the calibration wizard, saved
 * profiles and map sizes in grid squares. Pixel checks measure the grid in
 * the player window's screenshot.
 *
 * Calibration needs a fullscreen player display; CI machines have one
 * screen, so a test hook lets the player go fullscreen on the DM's display.
 */

const MM_PER_INCH = 25.4;

async function createScene(dm: Page) {
  await dm.evaluate(async () => {
    const id = crypto.randomUUID();
    await window.tabletop.engine.execute({
      type: 'batch',
      label: 'test scene',
      commands: [
        {
          type: 'scene.create',
          scene: {
            schemaVersion: 2,
            id,
            folderId: null,
            name: 'Grid test',
            notes: '',
            backgroundColor: '#000000',
            grid: {
              type: 'square',
              sizeMm: 25.4,
              originMm: { x: 0, y: 0 },
              color: '#000000',
              opacity: 0.5,
              lineWidthMm: 0.5,
            },
            layers: {
              background: { visible: true, opacity: 1 },
              map: { visible: true, opacity: 1 },
              foreground: { visible: true, opacity: 1 },
            },
            maps: [],
            fog: { enabled: false, initial: 'hidden', operations: [] },
          },
        },
        { type: 'scene.setActive', sceneId: id },
      ],
    });
  });
}

/** Sets the grid through the DM's grid panel (white, fully opaque, so it is easy to find). */
async function whiteGrid(dm: Page, type: 'Squares' | 'Hexes (flat top)' | 'No grid') {
  const panel = dm.getByTestId('grid-panel');
  await panel.getByLabel('Grid type').selectOption({ label: type });
  if (type !== 'No grid') {
    await panel.getByLabel('Grid colour').fill('#ffffff');
    await panel.getByLabel(/Grid opacity/).fill('100');
    await panel.getByLabel('Line width (mm)').fill('0.3');
    await panel.getByLabel('Line width (mm)').press('Enter');
  }
  // The colour/opacity controls apply after a short pause.
  await dm.waitForTimeout(500);
  await dm.getByRole('button', { name: 'Publish to players' }).click();
  await expect(dm.getByTestId('publish-status')).toHaveText(/Players see this scene/);
}

const bright = (img: Image, x: number, y: number) => img.pixel(x, y)[0] > 100;

/** Centres of the bright runs along row `y`. */
function brightColumns(img: Image, y: number): number[] {
  const centres: number[] = [];
  let start = -1;
  for (let x = 0; x <= img.width; x++) {
    const on = x < img.width && bright(img, x, y);
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      centres.push((start + x - 1) / 2);
      start = -1;
    }
  }
  return centres;
}

/** Rows that are bright almost all the way across (continuous horizontal lines). */
function fullRows(img: Image): number {
  let n = 0;
  for (let y = 0; y < img.height; y++) {
    let on = 0;
    for (let x = 0; x < img.width; x += 2) if (bright(img, x, y)) on++;
    if (on > (img.width / 2) * 0.9) n++;
  }
  return n;
}

async function shot(player: Page): Promise<Image> {
  // Let the frame with the newest scene be drawn.
  await player.waitForTimeout(400);
  return decodePng(await player.screenshot());
}

function meanSpacing(xs: number[]): number {
  const d = xs.slice(1).map((x, i) => x - xs[i]!);
  return d.reduce((a, b) => a + b, 0) / d.length;
}

async function openFullscreen(userDataDir: string) {
  const { app, dm } = await launch(userDataDir, { env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1' } });
  const id = await dm.evaluate(
    async () => (await window.tabletop.displays.getState()).displays[0]!.id,
  );
  await dm.evaluate((i) => window.tabletop.displays.select(i), id);
  const player = await playerWindow(app);
  await expect(player.getByTestId('player-output')).toHaveAttribute('data-calibration', /.+/);
  return { app, dm, player };
}

test('grid: squares, hexes or none, drawn on the player output from the scene settings', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    await createScene(dm);

    await whiteGrid(dm, 'Squares');
    let img = await shot(player);
    // Simulation fits the table area (here 1920 × 1080 px at 96 px/in) into the window.
    const tableMm = await dm.evaluate(
      async () => (await window.tabletop.displays.getState()).tableMm,
    );
    const pxPerMm = img.width / tableMm.width;
    const cols = brightColumns(img, Math.round(img.height / 2 + 12.7 * pxPerMm));
    expect(cols.length).toBeGreaterThan(5);
    expect(meanSpacing(cols)).toBeCloseTo(MM_PER_INCH * pxPerMm, 0);
    expect(fullRows(img)).toBeGreaterThan(3);

    await whiteGrid(dm, 'Hexes (flat top)');
    img = await shot(player);
    expect(brightColumns(img, Math.round(img.height / 2)).length).toBeGreaterThan(3);
    expect(fullRows(img)).toBe(0); // hex edges never form one continuous line across

    await whiteGrid(dm, 'No grid');
    img = await shot(player);
    expect(brightColumns(img, Math.round(img.height / 2))).toEqual([]);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('calibration wizard: size, corners, check, save — then loaded automatically next launch', async () => {
  const data = makeUserDataDir();
  let app: ElectronApplication | null = null;
  try {
    const first = await openFullscreen(data.dir);
    app = first.app;
    const { dm, player } = first;
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-calibration', 'none');
    const status = dm.getByTestId('calibration-status');
    await expect(status).toHaveText(/Not calibrated/);
    await createScene(dm);
    await whiteGrid(dm, 'Squares');

    // Step 1: the square. 6 inches at 96 px/in = 576 px; make it 601 px.
    await dm.getByRole('button', { name: 'Calibrate…' }).click();
    const wizard = dm.getByTestId('calibration-wizard');
    await expect(wizard).toHaveAttribute('data-step', 'Size');
    await expect(out).toHaveAttribute('data-overlay', 'square');
    await expect(dm.getByTestId('calibration-scale')).toContainText('Square: 576 px = 6 inches');
    await wizard.focus();
    for (let i = 0; i < 5; i++) await dm.keyboard.press('ArrowUp');
    await dm.keyboard.press('Shift+ArrowUp');
    await dm.keyboard.press('Shift+ArrowUp');
    await expect(dm.getByTestId('calibration-scale')).toContainText('Square: 601 px');
    const pxPerMm = 601 / (6 * MM_PER_INCH);
    await expect(out).toHaveAttribute('data-px-per-mm', String(pxPerMm));
    // The square on the output really is 601 px wide.
    let img = await shot(player);
    const edges = brightColumns(img, Math.round(img.height / 2 - 100));
    expect(edges.at(-1)! - edges[0]!).toBeGreaterThan(599);
    expect(edges.at(-1)! - edges[0]!).toBeLessThan(603);

    // Step 2: corners. Move corner 2 (top-right) 30 px left.
    await dm.getByRole('button', { name: 'Next' }).click();
    await expect(out).toHaveAttribute('data-overlay', 'corners');
    await wizard.focus();
    await dm.keyboard.press('2');
    await expect(dm.getByTestId('calibration-corner')).toContainText('Corner 2 (top-right)');
    for (let i = 0; i < 3; i++) await dm.keyboard.press('Shift+ArrowLeft');
    await expect(out).toHaveAttribute('data-warped', 'true');
    // The top-right corner of the output is now outside the picture: black.
    img = await shot(player);
    expect(img.pixel(img.width - 5, 5)).toEqual([0, 0, 0]);
    // Put it back (this test measures the grid without a warp below).
    for (let i = 0; i < 3; i++) await dm.keyboard.press('Shift+ArrowRight');
    await expect(out).toHaveAttribute('data-warped', 'false');
    // Rear projection: mirrored output.
    await wizard.getByLabel(/Rear projection/).check();
    await expect(out).toHaveAttribute('data-mirror', 'true');
    await wizard.getByLabel(/Rear projection/).uncheck();

    // Step 3: check. Step 4: save.
    await dm.getByRole('button', { name: 'Next' }).click();
    await expect(out).toHaveAttribute('data-overlay', 'check');
    await dm.getByRole('button', { name: 'Next' }).click();
    await wizard.getByLabel('Calibration name').fill('Test projector');
    await dm.getByRole('button', { name: 'Save calibration' }).click();
    await expect(wizard).toHaveCount(0);
    await expect(out).toHaveAttribute('data-calibration', 'Test projector');
    await expect(out).toHaveAttribute('data-overlay', '');
    await expect(status).toHaveText(`1 inch = ${(pxPerMm * MM_PER_INCH).toFixed(1)} px`);

    // The map grid is now drawn at the calibrated size: 1 inch = 100.17 px.
    img = await shot(player);
    const cols = brightColumns(img, Math.round(img.height / 2 + 12.7 * pxPerMm));
    expect(cols.length).toBeGreaterThan(8);
    expect(Math.abs(meanSpacing(cols) - MM_PER_INCH * pxPerMm)).toBeLessThan(0.5);
    // 12 squares = 12 inches (or as many squares as fit: CI screens can be small).
    const n = Math.min(12, cols.length - 1);
    const span = cols[n]! - cols[0]!;
    expect(Math.abs(span / pxPerMm - n * MM_PER_INCH)).toBeLessThan(MM_PER_INCH / 20);
    await app.close();
    app = null;

    // Next launch: the same display gets the saved calibration automatically.
    const second = await openFullscreen(data.dir);
    app = second.app;
    const out2 = second.player.getByTestId('player-output');
    await expect(out2).toHaveAttribute('data-calibration', 'Test projector');
    await expect(out2).toHaveAttribute('data-px-per-mm', String(pxPerMm));
    await expect(second.dm.getByTestId('calibration-panel').getByRole('combobox')).toHaveValue(
      /.+/,
    );
    // Choosing "None" goes back to 96 px per inch.
    await second.dm
      .getByTestId('calibration-panel')
      .getByRole('combobox')
      .selectOption({ label: 'None (96 px per inch, not to scale)' });
    await expect(out2).toHaveAttribute('data-calibration', 'none');
  } finally {
    await app?.close();
    data.cleanup();
  }
});

test('cancelling the wizard puts the map back and saves nothing', async () => {
  const data = makeUserDataDir();
  const { app, dm, player } = await openFullscreen(data.dir);
  try {
    const out = player.getByTestId('player-output');
    await dm.getByRole('button', { name: 'Calibrate…' }).click();
    await expect(out).toHaveAttribute('data-overlay', 'square');
    await dm.getByTestId('calibration-wizard').focus();
    await dm.keyboard.press('Shift+ArrowUp');
    await dm.getByRole('button', { name: 'Cancel' }).click();
    await expect(out).toHaveAttribute('data-overlay', '');
    await expect(out).toHaveAttribute('data-calibration', 'none');
    expect(Number(await out.getAttribute('data-px-per-mm'))).toBeCloseTo(
      (96 / MM_PER_INCH) * (await dm.evaluate(() => window.devicePixelRatio)),
      6,
    );
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('map size in grid squares: 10 squares wide on a 1-inch grid = 10 inches', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await app.evaluate(
      ({ dialog }, p) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as never;
      },
      fileURLToPath(new URL('../../fixtures/maps/quadrants.png', import.meta.url)),
    );
    await dm.getByRole('button', { name: 'Add map…' }).click();
    const size = dm.getByTestId('map-size');
    await expect(size).toBeVisible();
    const squares = size.getByLabel(/Squares wide/);
    await squares.fill('10');
    await squares.press('Enter');
    await expect(size).toContainText('10 × 10 squares · 10 × 10 in on the table');
    let map = await dm.evaluate(async () => {
      const s = await window.tabletop.engine.getSnapshot();
      return Object.values(s.state.scenes)[0]!.maps[0]!;
    });
    expect(map.widthMm).toBeCloseTo(254, 6);
    expect(map.heightMm).toBeCloseTo(254, 6);
    // Squares line up with the grid: the top-left corner is on a grid corner.
    expect(((map.centerMm.x - map.widthMm / 2) / 25.4) % 1).toBeCloseTo(0, 6);
    // The file is 256 px wide: 32 px per square = 8 squares.
    const px = size.getByLabel(/Pixels per square/);
    await expect(px).toHaveValue('25.6');
    await px.fill('32');
    await px.press('Enter');
    await expect(size).toContainText('8 × 8 squares');
    map = await dm.evaluate(async () => {
      const s = await window.tabletop.engine.getSnapshot();
      return Object.values(s.state.scenes)[0]!.maps[0]!;
    });
    expect(map.widthMm).toBeCloseTo(8 * 25.4, 6);
  } finally {
    await app.close();
    data.cleanup();
  }
});
