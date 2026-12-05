import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';

/**
 * Frame cap (fix after the M1.3 benchmark: 238 fps on a 59 Hz projector).
 * The player and DM windows draw at most as many frames as their display
 * refreshes, and nothing while nothing changes; only the benchmark is uncapped.
 *
 * The test pretends every display refreshes at a few Hz (TABLETOP_E2E_REFRESH_HZ),
 * below the animation-frame clock of the test machine (CI renders in software
 * and its clock can drop to ~6 Hz), so the cap is visible.
 */
const CAP_HZ = 3;

/**
 * Frames drawn per second over `ms` and the animation-frame clock's rate in
 * the same window, both counted inside the page (`attr` is updated on every
 * drawn frame).
 */
async function measure(page: Page, el: Locator, attr: string, ms = 3000) {
  const handle = await el.elementHandle();
  const r = await page.evaluate(
    ({ node, name, duration }) =>
      new Promise<{ drawn: number; raf: number; elapsed: number }>((resolve) => {
        const count = () => Number(node!.getAttribute(name) ?? '0');
        let n = 0;
        let r0: number | null = null;
        let t0 = 0;
        const tick = (now: number) => {
          if (r0 === null) {
            r0 = count();
            t0 = now;
          } else n++;
          if (now - t0 >= duration) resolve({ drawn: count() - r0, raf: n, elapsed: now - t0 });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { node: handle, name: attr, duration: ms },
  );
  return {
    drawn: r.drawn,
    seconds: r.elapsed / 1000,
    drawnPerS: (r.drawn * 1000) / r.elapsed,
    rafPerS: (r.raf * 1000) / r.elapsed,
  };
}

/** At most one frame per cap interval (the pacer allows 10 % timing jitter), plus one. */
const maxFrames = (capHz: number, seconds: number) => Math.floor(seconds * capHz * 1.12) + 1;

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
    // The check needs the frame clock to run faster than the cap. On a busy CI machine (other e2e
    // tests in parallel) it can briefly drop below that: measure again rather than judge nothing.
    let p = await measure(player, out, 'data-renders');
    for (let i = 0; i < 5 && p.rafPerS <= CAP_HZ * 1.5; i++) {
      console.log(`frame clock only ${p.rafPerS.toFixed(1)} Hz (machine busy), measuring again`);
      await player.waitForTimeout(2000);
      p = await measure(player, out, 'data-renders');
    }
    const d = await measure(dm, preview, 'data-renders');
    console.log(
      `video map, cap ${CAP_HZ} Hz: player ${p.drawnPerS.toFixed(1)} fps (frame clock ` +
        `${p.rafPerS.toFixed(1)} Hz), DM preview ${d.drawnPerS.toFixed(1)} fps`,
    );
    expect(p.rafPerS).toBeGreaterThan(CAP_HZ * 1.5); // the clock runs faster than the cap…
    expect(p.drawn).toBeLessThanOrEqual(maxFrames(CAP_HZ, p.seconds)); // …but frames are capped
    expect(p.drawnPerS).toBeGreaterThan(CAP_HZ / 3); // and the video still animates
    expect(d.drawn).toBeLessThanOrEqual(maxFrames(CAP_HZ, d.seconds));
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
    expect(ps.drawn).toBe(0);
    expect(ds.drawn).toBe(0);
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('only the benchmark runs uncapped', async () => {
  // CI draws the 4K benchmark (video + fog painted every frame) in software at only a few fps.
  test.setTimeout(120_000);
  // A very low cap, so "uncapped" is visible even at a slow frame clock.
  const BENCH_CAP_HZ = 1;
  const data = makeUserDataDir();
  const dir = mkdtempSync(join(tmpdir(), 'tabletop-bench-'));
  const { app, dm } = await launch(data.dir, {
    env: {
      TABLETOP_E2E_REFRESH_HZ: String(BENCH_CAP_HZ),
      // Long enough that the measurement below always falls inside the benchmark run.
      TABLETOP_E2E_BENCHMARK_MS: '20000',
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
    const b = await measure(player, out, 'data-renders', 2000);
    const modeAfter = await out.getAttribute('data-mode');
    console.log(
      `benchmark: mode=${modeAfter}, ` +
        `animating=${await out.getAttribute('data-animating')}, ` +
        `render errors: ${(await out.getAttribute('data-render-errors')) || 'none'}`,
    );
    console.log(
      `benchmark: ${b.drawnPerS.toFixed(1)} fps (frame clock ${b.rafPerS.toFixed(1)} Hz)`,
    );
    expect(modeAfter, 'the benchmark ended before the measurement did').toBe('benchmark');
    // More frames than the 1 Hz cap allows (the benchmark draws in its own loop, as fast as the
    // PC can; the next test shows it does not depend on the frame clock at all).
    expect(b.drawn).toBeGreaterThan(maxFrames(BENCH_CAP_HZ, b.seconds));
    await expect(dm.getByTestId('benchmark-result')).toContainText('Median', { timeout: 90_000 });
    // Back to normal: capped again.
    await expect(out).toHaveAttribute('data-mode', 'map');
    await expect(out).toHaveAttribute('data-max-fps', String(BENCH_CAP_HZ));
  } finally {
    await app.close();
    data.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the benchmark is not tied to the display refresh, and the DM window stays still while it runs', async () => {
  // Fix after the M1.5 benchmark: (1) it timed animation frames, so it measured the display's
  // refresh rate (16.7 ms frames) instead of the PC; (2) the DM window repainted a seconds
  // counter once per second, and each repaint cost the player output a frame (a 33 ms hitch
  // every ~60 frames).
  test.setTimeout(120_000);
  const data = makeUserDataDir();
  const dir = mkdtempSync(join(tmpdir(), 'tabletop-bench-'));
  const { app, dm } = await launch(data.dir, {
    env: { TABLETOP_E2E_BENCHMARK_MS: '20000', TABLETOP_E2E_BENCHMARK_DIR: dir },
  });
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    await expect(out).toHaveAttribute('data-mode', 'map');
    // A display that refreshes once per second: anything paced by animation frames gets ≤ 1 fps.
    await player.evaluate(() => {
      const real = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        window.setTimeout(() => real(cb), 1000) as unknown as number;
    });
    await dm.getByRole('button', { name: /Run benchmark/ }).click();
    await expect(out).toHaveAttribute('data-mode', 'benchmark');
    await expect(out).toHaveAttribute('data-loaded-maps', '1', { timeout: 30_000 });

    // The DM window: no DOM change and no preview frame for 3 s in the middle of the run.
    const preview = dm.getByTestId('map-viewport').locator('.viewport-canvas');
    const rendersBefore = await preview.getAttribute('data-renders');
    const mutations = await dm.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const seen: string[] = [];
          const mo = new MutationObserver((list) => {
            for (const m of list) {
              const t = m.target as Element;
              seen.push(`${m.type} ${t.nodeName}.${t.className ?? ''} ${m.attributeName ?? ''}`);
            }
          });
          mo.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
          setTimeout(() => {
            mo.disconnect();
            resolve(seen);
          }, 3000);
        }),
    );
    expect(mutations, 'the DM window changed during the benchmark').toEqual([]);
    expect(await preview.getAttribute('data-renders')).toBe(rendersBefore);
    expect(await out.getAttribute('data-mode'), 'the benchmark ended too early').toBe('benchmark');

    await expect(dm.getByTestId('benchmark-result')).toContainText('Median', { timeout: 90_000 });
    const file = readdirSync(dir).find((f) => f.endsWith('.json'))!;
    const report = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    console.log(
      `benchmark with a 1 Hz frame clock: ${report.frames.frames} frames, ` +
        `${report.frames.fpsAverage} fps average, median ${report.frames.fpsMedian}`,
    );
    expect(report.pacing).toMatch(/^uncapped/);
    // Faster than the (1 Hz) frame clock: the benchmark draws as fast as the PC can.
    expect(report.frames.fpsAverage).toBeGreaterThan(1.5);
  } finally {
    await app.close();
    data.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});
