import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';
import { decodePng, near, type Image } from './png';

/**
 * Step 1.5: manual fog of war. Players see fog opaque (exact black), the DM
 * sees through it, every change waits for Publish (or goes out by itself with
 * auto-publish, only once a stroke is finished), and the player output never
 * shows the map through fog: no seams, nothing while the DM paints.
 *
 * The quadrant map (red / green / blue / yellow) is a square fitted into the
 * 16:9 table area (508 × 285.75 mm), so it spans x, y ∈ [−142.9, 142.9] mm.
 */

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/maps/${name}`, import.meta.url));

const BLACK: [number, number, number] = [0, 0, 0];
const RED: [number, number, number] = [255, 0, 0];
const TABLE = { width: 508, height: 285.75 };
/** Centres of the quadrants in table-mm. */
const Q = {
  red: { x: -71, y: -71 },
  green: { x: 71, y: -71 },
  blue: { x: -71, y: 71 },
  yellow: { x: 71, y: 71 },
};

interface View {
  centerMm: { x: number; y: number };
  pxPerMm: number;
  rotationDeg: number;
}

async function setup() {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as never;
  }, fixture('quadrants.png'));
  await dm.getByRole('button', { name: 'Add map…' }).click();
  await expect(
    dm.getByTestId('map-list').locator('li', { hasText: 'quadrants.png' }),
  ).toBeVisible();
  await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
  const player = await playerWindow(app);
  const canvas = dm.getByTestId('map-viewport').locator('.viewport-canvas');
  await expect(canvas).toHaveAttribute('data-view', /pxPerMm/);
  const close = async () => {
    await app.close();
    data.cleanup();
  };
  return { app, dm, player, canvas, close };
}

const fogPanel = (dm: Page) => dm.getByTestId('fog-panel');

async function publish(dm: Page) {
  await dm.getByRole('button', { name: 'Publish to players' }).click();
  await expect(dm.getByTestId('publish-status')).toHaveText(/Players see this scene/);
}

async function turnFogOn(dm: Page) {
  await fogPanel(dm).getByRole('checkbox', { name: 'Fog of war on' }).check();
  await expect(fogPanel(dm).getByRole('radio', { name: 'Brush' })).toBeVisible();
}

/** Table-mm → page coordinates in the DM viewport. */
async function dmPoint(canvas: Locator, p: { x: number; y: number }) {
  const view = JSON.parse((await canvas.getAttribute('data-view'))!) as View;
  const box = (await canvas.boundingBox())!;
  const a = (view.rotationDeg * Math.PI) / 180;
  const dx = (p.x - view.centerMm.x) * view.pxPerMm;
  const dy = (p.y - view.centerMm.y) * view.pxPerMm;
  return {
    x: box.x + box.width / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    y: box.y + box.height / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  };
}

/** Drags with the left button along table-mm points in the DM viewport. */
async function dragMm(dm: Page, canvas: Locator, points: { x: number; y: number }[]) {
  const first = await dmPoint(canvas, points[0]!);
  await dm.mouse.move(first.x, first.y);
  await dm.mouse.down();
  for (const p of points.slice(1)) {
    const s = await dmPoint(canvas, p);
    await dm.mouse.move(s.x, s.y, { steps: 6 });
  }
  await dm.mouse.up();
}

async function clickMm(dm: Page, canvas: Locator, p: { x: number; y: number }) {
  const s = await dmPoint(canvas, p);
  await dm.mouse.click(s.x, s.y);
}

/** The player output, after the newest frame has been drawn. */
async function playerShot(player: Page): Promise<Image> {
  await player.waitForTimeout(300);
  return decodePng(await player.screenshot());
}

/** Table-mm → pixel in the simulation player window (the whole table area, fitted). */
function playerPx(img: Image, p: { x: number; y: number }) {
  const k = Math.min(img.width / TABLE.width, img.height / TABLE.height);
  return { x: img.width / 2 + p.x * k, y: img.height / 2 + p.y * k, k };
}

function at(img: Image, p: { x: number; y: number }) {
  const q = playerPx(img, p);
  return img.pixel(q.x, q.y);
}

async function fogOps(dm: Page) {
  return dm.evaluate(async () => {
    const s = await window.tabletop.engine.getSnapshot();
    const scene = s.state.scenes[s.state.campaign.activeSceneId!]!;
    return { fog: scene.fog, published: s.publishedRevision };
  });
}

test('fog: opaque for players, see-through for the DM; painting waits for Publish', async () => {
  const { dm, player, canvas, close } = await setup();
  try {
    await publish(dm);
    let img = await playerShot(player);
    expect(near(at(img, Q.red), RED)).toBe(true); // fog is off for a new scene

    await turnFogOn(dm);
    // The players still see the map: turning fog on is an edit like any other.
    img = await playerShot(player);
    expect(near(at(img, Q.red), RED)).toBe(true);
    await publish(dm);
    img = await playerShot(player);
    for (const q of Object.values(Q)) expect(at(img, q)).toEqual(BLACK);

    // The DM sees the map through the fog (darkened and tinted, not black, not the bare map).
    const dmImg = decodePng(await canvas.screenshot());
    const box = (await canvas.boundingBox())!;
    const red = await dmPoint(canvas, Q.red);
    const dmRed = dmImg.pixel(red.x - box.x, red.y - box.y);
    expect(dmRed[0]).toBeGreaterThan(70);
    expect(dmRed[0]).toBeLessThan(180);

    // Brush: reveal across the red quadrant.
    await fogPanel(dm).getByRole('radio', { name: 'Brush' }).click();
    await expect(canvas).toHaveAttribute('data-fog-tool', 'brush');
    await dragMm(dm, canvas, [
      { x: -110, y: -71 },
      { x: -30, y: -71 },
    ]);
    await expect.poll(async () => (await fogOps(dm)).fog.operations.length).toBe(1);
    const op = (await fogOps(dm)).fog.operations[0]!;
    expect(op.mode).toBe('reveal');
    expect(op.shape.kind).toBe('stroke');
    // 1-inch brush by default.
    expect(op.shape.kind === 'stroke' && op.shape.radiusMm).toBeCloseTo(12.7, 3);

    // Not published yet: the players still see black everywhere.
    await expect(dm.getByTestId('publish-status')).toHaveText(/not yet shown/);
    img = await playerShot(player);
    expect(at(img, Q.red)).toEqual(BLACK);

    await publish(dm);
    img = await playerShot(player);
    expect(near(at(img, Q.red), RED)).toBe(true);
    expect(at(img, Q.green)).toEqual(BLACK);
    expect(at(img, { x: -71, y: -100 })).toEqual(BLACK); // above the 1-inch-wide stroke
  } finally {
    await close();
  }
});

test('fog tools: rectangle, circle and polygon reveal; hide re-fogs; hide all / reveal all; undo / redo', async () => {
  const { dm, player, canvas, close } = await setup();
  try {
    await turnFogOn(dm);
    const panel = fogPanel(dm);

    await panel.getByRole('radio', { name: 'Rectangle' }).click();
    await dragMm(dm, canvas, [
      { x: -120, y: -120 },
      { x: -20, y: -20 },
    ]);
    await panel.getByRole('radio', { name: 'Circle' }).click();
    await dragMm(dm, canvas, [Q.green, { x: Q.green.x + 30, y: Q.green.y }]);
    await panel.getByRole('radio', { name: 'Polygon' }).click();
    for (const p of [
      { x: -120, y: 30 },
      { x: -20, y: 30 },
      { x: -70, y: 120 },
    ]) {
      await clickMm(dm, canvas, p);
    }
    await expect(canvas).toHaveAttribute('data-polygon-corners', '3');
    await dm.keyboard.press('Enter');
    await expect
      .poll(async () => (await fogOps(dm)).fog.operations.map((o) => o.shape.kind))
      .toEqual(['rect', 'circle', 'polygon']);
    const circle = (await fogOps(dm)).fog.operations[1]!.shape;
    expect(circle.kind === 'circle' && circle.radiusMm).toBeCloseTo(30, 0);

    // Hide mode: re-fog the middle of the circle.
    await panel.getByRole('radio', { name: 'Hide' }).click();
    await panel.getByRole('radio', { name: 'Circle' }).click();
    await dragMm(dm, canvas, [Q.green, { x: Q.green.x + 10, y: Q.green.y }]);
    await expect.poll(async () => (await fogOps(dm)).fog.operations.length).toBe(4);
    expect((await fogOps(dm)).fog.operations[3]!.mode).toBe('hide');

    await publish(dm);
    let img = await playerShot(player);
    expect(near(at(img, Q.red), RED)).toBe(true); // rectangle
    expect(near(at(img, { x: -70, y: 60 }), [0, 0, 255])).toBe(true); // polygon (blue quadrant)
    expect(near(at(img, { x: Q.green.x + 20, y: Q.green.y }), [0, 255, 0])).toBe(true); // circle ring
    expect(at(img, Q.green)).toEqual(BLACK); // re-fogged centre
    expect(at(img, Q.yellow)).toEqual(BLACK); // never revealed

    // Undo (button) removes the hide; redo puts it back; Ctrl+Z undoes too.
    await panel.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => (await fogOps(dm)).fog.operations.length).toBe(3);
    await panel.getByRole('button', { name: 'Redo' }).click();
    await expect.poll(async () => (await fogOps(dm)).fog.operations.length).toBe(4);
    await canvas.click({ button: 'right' }); // focus the page without drawing
    await dm.keyboard.press('Control+z');
    await expect.poll(async () => (await fogOps(dm)).fog.operations.length).toBe(3);
    await publish(dm);
    img = await playerShot(player);
    expect(near(at(img, Q.green), [0, 255, 0])).toBe(true);

    // Reveal all / hide all.
    await panel.getByRole('button', { name: 'Reveal all' }).click();
    await expect
      .poll(async () => (await fogOps(dm)).fog)
      .toMatchObject({ initial: 'revealed', operations: [] });
    await publish(dm);
    img = await playerShot(player);
    expect(near(at(img, Q.yellow), [255, 255, 0])).toBe(true);
    await panel.getByRole('button', { name: 'Hide all' }).click();
    await publish(dm);
    img = await playerShot(player);
    for (const q of Object.values(Q)) expect(at(img, q)).toEqual(BLACK);
    // …and hide all is undoable too.
    await panel.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => (await fogOps(dm)).fog.initial).toBe('revealed');
  } finally {
    await close();
  }
});

test('auto-publish fog: players see a stroke once it is finished — never while it is painted', async () => {
  const { dm, player, canvas, close } = await setup();
  try {
    await turnFogOn(dm);
    await publish(dm);
    // An unrelated, unpublished edit must not go out with the fog.
    await dm.getByTestId('grid-panel').getByLabel('Grid type').selectOption({ label: 'No grid' });
    await fogPanel(dm)
      .getByRole('checkbox', { name: /Auto-publish fog/ })
      .check();
    await fogPanel(dm).getByRole('radio', { name: 'Brush' }).click();
    const revision = Number(
      await player.getByTestId('player-output').getAttribute('data-revision'),
    );

    // Paint, but keep the button down: nothing may reach the players.
    const a = await dmPoint(canvas, { x: -110, y: -71 });
    const b = await dmPoint(canvas, { x: -30, y: -71 });
    await dm.mouse.move(a.x, a.y);
    await dm.mouse.down();
    await dm.mouse.move(b.x, b.y, { steps: 10 });
    let img = await playerShot(player);
    expect(at(img, Q.red)).toEqual(BLACK);
    expect(at(img, { x: -100, y: -71 })).toEqual(BLACK);
    await expect(player.getByTestId('player-output')).toHaveAttribute(
      'data-revision',
      String(revision),
    );

    await dm.mouse.up();
    await expect(player.getByTestId('player-output')).toHaveAttribute(
      'data-revision',
      String(revision + 1),
    );
    img = await playerShot(player);
    expect(near(at(img, Q.red), RED)).toBe(true);
    // The grid change is still waiting for Publish.
    await expect(dm.getByTestId('publish-status')).toHaveText(/not yet shown/);
  } finally {
    await close();
  }
});

test('no fog leaks on the player output: every fogged pixel is exactly black, across tile borders', async () => {
  const { dm, player, close } = await setup();
  try {
    // Small reveals scattered over the table: fog tiles and plain fog meet in many places on screen.
    const spots = [
      { x: -200, y: -110 },
      { x: -128, y: 0 },
      { x: 0, y: 0 },
      { x: 128, y: -128 },
      { x: 60, y: 100 },
      { x: 200, y: 50 },
    ];
    await dm.evaluate(async (pts) => {
      const t = window.tabletop.engine;
      const s = await t.getSnapshot();
      const sceneId = s.state.campaign.activeSceneId!;
      await t.execute({ type: 'fog.setEnabled', sceneId, enabled: true });
      for (const [i, p] of pts.entries()) {
        await t.execute({
          type: 'fog.addOperation',
          sceneId,
          operation: {
            id: `spot-${i}`,
            mode: 'reveal',
            shape: { kind: 'circle', centerMm: p, radiusMm: 6 },
          },
        });
      }
      await t.publish();
    }, spots);
    const img = await playerShot(player);
    const k = playerPx(img, { x: 0, y: 0 }).k;
    let leaks = 0;
    let first = '';
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const mx = (x + 0.5 - img.width / 2) / k;
        const my = (y + 0.5 - img.height / 2) / k;
        // Skip the revealed circles (plus a margin for their anti-aliased edge).
        if (spots.some((p) => Math.hypot(mx - p.x, my - p.y) < 6 + 3 / k + 1)) continue;
        const [r, g, b] = img.pixel(x, y);
        if (r !== 0 || g !== 0 || b !== 0) {
          if (!leaks) first = `(${x}, ${y}) = ${r},${g},${b}`;
          leaks++;
        }
      }
    }
    expect(leaks, `first leaking pixel ${first}`).toBe(0);
    // The revealed spots on the map do show.
    expect(at(img, { x: 128, y: -128 })).not.toEqual(BLACK);
    expect(at(img, { x: 60, y: 100 })).not.toEqual(BLACK);
  } finally {
    await close();
  }
});

test('no fog leaks through the projector path: warp, rotation and mirror keep fog seamless', async () => {
  const data = makeUserDataDir();
  // CI has one screen: a test hook lets the player go fullscreen on the DM's display.
  const { app, dm } = await launch(data.dir, { env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1' } });
  try {
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as never;
    }, fixture('quadrants.png'));
    await dm.getByRole('button', { name: 'Add map…' }).click();
    await expect(
      dm.getByTestId('map-list').locator('li', { hasText: 'quadrants.png' }),
    ).toBeVisible();
    const id = await dm.evaluate(
      async () => (await window.tabletop.displays.getState()).displays[0]!.id,
    );
    await dm.evaluate((i) => window.tabletop.displays.select(i), id);
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-calibration', /.+/);
    // A keystoned, rotated, mirrored output, like a projector on a tripod projecting from below.
    await dm.evaluate(() =>
      window.tabletop.calibration.preview({
        geometry: {
          pxPerMm: 3.37,
          rotationDeg: 90,
          mirror: true,
          corners: [
            { x: 0.06, y: 0.03 },
            { x: 0.97, y: 0.0 },
            { x: 0.91, y: 0.98 },
            { x: 0.02, y: 0.93 },
          ],
        },
        overlay: null,
      }),
    );
    await expect(out).toHaveAttribute('data-warped', 'true');
    await expect(out).toHaveAttribute('data-mirror', 'true');
    // Fog tiles everywhere on the map (revealed, then hidden again) next to untouched fog.
    await dm.evaluate(async () => {
      const t = window.tabletop.engine;
      const s = await t.getSnapshot();
      const sceneId = s.state.campaign.activeSceneId!;
      await t.execute({ type: 'fog.setEnabled', sceneId, enabled: true });
      let n = 0;
      for (let x = -140; x <= 140; x += 70) {
        for (let y = -140; y <= 140; y += 70) {
          await t.execute({
            type: 'fog.addOperation',
            sceneId,
            operation: {
              id: `r${n++}`,
              mode: 'reveal',
              shape: { kind: 'circle', centerMm: { x, y }, radiusMm: 20 },
            },
          });
        }
      }
      await t.execute({
        type: 'fog.addOperation',
        sceneId,
        operation: {
          id: 'cover',
          mode: 'hide',
          shape: { kind: 'rect', minMm: { x: -200, y: -200 }, widthMm: 400, heightMm: 400 },
        },
      });
      await t.publish();
    });
    await expect(out).toHaveAttribute('data-loaded-maps', '1');
    const img = await playerShot(player);
    let lit = 0;
    let first = '';
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const [r, g, b] = img.pixel(x, y);
        if (r || g || b) {
          if (!lit) first = `(${x}, ${y}) = ${r},${g},${b}`;
          lit++;
        }
      }
    }
    expect(lit, `first lit pixel ${first}`).toBe(0);

    // Sanity check: with fog off the same output shows the map.
    await dm.evaluate(async () => {
      const t = window.tabletop.engine;
      const s = await t.getSnapshot();
      await t.execute({
        type: 'fog.setEnabled',
        sceneId: s.state.campaign.activeSceneId!,
        enabled: false,
      });
      await t.publish();
    });
    const clear = await playerShot(player);
    expect(clear.pixel(clear.width / 2 - 20, clear.height / 2 - 20)).not.toEqual(BLACK);
  } finally {
    await app.close();
    data.cleanup();
  }
});
