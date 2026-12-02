import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';

/**
 * Frame cap (fix after the M1.3 benchmark: 238 fps on a 59 Hz projector).
 * The player and DM windows draw at most as many frames as their display
 * refreshes, and nothing while nothing changes; only the benchmark is uncapped.
 *
 * The test pretends every display refreshes at 10 Hz (TABLETOP_E2E_REFRESH_HZ),
 * well below the 60 Hz animation-frame clock of the test machine, so the cap
 * is clearly visible.
 */
const CAP_HZ = 10;

async function rendersOf(el: Locator, attr: string): Promise<number> {
  return Number((await el.getAttribute(attr)) ?? '0');
}

/** Frames drawn per second over `ms`, and the animation-frame clock's rate in the same window. */
async function measure(page: Page, el: Locator, attr: string, ms = 2000) {
  const r0 = await rendersOf(el, attr);
  const raf = await page.evaluate(
    (duration) =>
      new Promise<number>((resolve) => {
        let n = 0;
        const end = performance.now() + duration;
        const tick = (now: number) => {
          n++;
          if (now >= end) resolve(n);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
  // The counters are refreshed every 250 ms.
  await page.waitForTimeout(300);
  const r1 = await rendersOf(el, attr);
  return { drawnPerS: ((r1 - r0) * 1000) / (ms + 300), rafPerS: (raf * 1000) / ms };
}

test('player and DM preview draw in step with the display refresh rate, and not at all when idle', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir, { env: { TABLETOP_E2E_REFRESH_HZ: String(CAP_HZ) } });
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    const preview = dm.getByTestId('map-viewport').locator('.viewport-canvas');

    // Animated map: drawn at the cap, not at the animation-frame clock's rate.
    await dm.getByRole('button', { name: 'Add sample video map' }).click();
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 15_000 });
    await expect(out).toHaveAttribute('data-max-fps', String(CAP_HZ));
    const p = await measure(player, out, 'data-renders');
    const d = await measure(dm, preview, 'data-renders');
    console.log(
      `video map, cap ${CAP_HZ} Hz: player ${p.drawnPerS.toFixed(1)} fps (frame clock ` +
        `${p.rafPerS.toFixed(1)} Hz), DM preview ${d.drawnPerS.toFixed(1)} fps`,
    );
    expect(p.rafPerS).toBeGreaterThan(CAP_HZ * 2); // the clock runs faster than the cap…
    expect(p.drawnPerS).toBeLessThanOrEqual(CAP_HZ + 1); // …but frames are capped
    expect(p.drawnPerS).toBeGreaterThan(CAP_HZ / 3); // and the video still animates
    expect(d.drawnPerS).toBeLessThanOrEqual(CAP_HZ + 1);
    expect(d.drawnPerS).toBeGreaterThan(CAP_HZ / 3);

    // Still image only: once drawn, nothing more.
    await dm.getByRole('button', { name: 'Remove sample-water-loop.webm' }).click();
    await dm.getByRole('button', { name: 'Add sample image map' }).click();
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 15_000 });
    await player.waitForTimeout(1000);
    const ps = await measure(player, out, 'data-renders');
    const ds = await measure(dm, preview, 'data-renders');
    console.log(`still image: player ${ps.drawnPerS} fps, DM preview ${ds.drawnPerS} fps`);
    expect(ps.drawnPerS).toBe(0);
    expect(ds.drawnPerS).toBe(0);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('only the benchmark runs uncapped', async () => {
  // A very low cap: CI draws the 4K benchmark in software at only a few fps.
  const BENCH_CAP_HZ = 2;
  const data = makeUserDataDir();
  const dir = mkdtempSync(join(tmpdir(), 'tabletop-bench-'));
  const { app, dm } = await launch(data.dir, {
    env: {
      TABLETOP_E2E_REFRESH_HZ: String(BENCH_CAP_HZ),
      TABLETOP_E2E_BENCHMARK_MS: '4000',
      TABLETOP_E2E_BENCHMARK_DIR: dir,
    },
  });
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    await dm.getByRole('button', { name: /Run benchmark/ }).click();
    await expect(out).toHaveAttribute('data-mode', 'benchmark');
    await expect(out).toHaveAttribute('data-max-fps', 'uncapped');
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 30_000 });
    const b = await measure(player, out, 'data-renders', 1500);
    console.log(
      `benchmark: ${b.drawnPerS.toFixed(1)} fps (frame clock ${b.rafPerS.toFixed(1)} Hz)`,
    );
    // Every animation frame is drawn (CI renders 4K in software, so the clock itself is slow).
    expect(b.drawnPerS).toBeGreaterThan(BENCH_CAP_HZ + 1);
    expect(b.drawnPerS).toBeGreaterThanOrEqual(b.rafPerS * 0.7);
    await expect(dm.getByTestId('benchmark-result')).toContainText('Median', { timeout: 45_000 });
    // Back to normal: capped again.
    await expect(out).toHaveAttribute('data-mode', 'map');
    await expect(out).toHaveAttribute('data-max-fps', String(BENCH_CAP_HZ));
  } finally {
    await app.close();
    data.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});
