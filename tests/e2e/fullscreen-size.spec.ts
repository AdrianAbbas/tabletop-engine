import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { coversDisplay } from '../../apps/desktop/src/shared/output-size';
import { launch, makeUserDataDir, playerWindow } from './helpers';

/**
 * Regression test for the M1.2 physical check: on Windows the fullscreen
 * player window came out 1934 × 1087 on a 1920 × 1080 display (see
 * `player-window-options.ts`). Its drawable area must be exactly the
 * display's real pixel size.
 *
 * CI machines have one screen, so a test hook lets the player window go
 * fullscreen on the DM's display.
 *
 * - Windows (the shipping platform, real window manager): the runner's own
 *   scale; the window must be in real fullscreen and exactly cover the
 *   display. (Chromium's --force-device-scale-factor doesn't behave like a
 *   Windows scale setting there — it reports bogus display sizes — so other
 *   scales and mixed scales are covered by the unit tests and the physical
 *   check in docs/testing/M1.3-physical.md.)
 * - Linux (Xvfb, no window manager: X11 keeps a screen-sized window at
 *   1919 × 1079 whatever we ask) at 100/125/150 %: the size check must report
 *   what it measured truthfully, in the pattern and the DM window.
 */
const scales = process.platform === 'win32' ? [1] : [1, 1.25, 1.5];

async function openFullscreen(scale: number) {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir, {
    args: scale === 1 ? [] : [`--force-device-scale-factor=${scale}`],
    env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1' },
  });
  const display = await dm.evaluate(async () => {
    const s = await window.tabletop.displays.getState();
    return s.displays.find((d) => d.primary) ?? s.displays[0]!;
  });
  await dm.evaluate((id) => window.tabletop.displays.select(id), display.id);
  const player = await playerWindow(app);
  return { app, dm, player, display, cleanup: data.cleanup };
}

const playerWin = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes('/player/'),
    )!;
    const d = screen.getPrimaryDisplay();
    return {
      fullScreen: win.isFullScreen(),
      bounds: win.getBounds(),
      content: win.getContentBounds(),
      display: d.bounds,
      geometry: { dipWidth: d.size.width, dipHeight: d.size.height, scaleFactor: d.scaleFactor },
    };
  });

async function label(player: Page) {
  return player.getByTestId('player-output').getAttribute('data-label');
}

for (const scale of scales) {
  test(`fullscreen player output matches the display at ${scale * 100} % scale`, async () => {
    const { app, dm, player, display, cleanup } = await openFullscreen(scale);
    try {
      const canvas = player.getByTestId('player-output');
      await expect(canvas).toHaveAttribute('data-measured', /^\d+x\d+$/, { timeout: 15_000 });

      if (process.platform === 'win32') {
        await expect(canvas, `label: ${await label(player)}`).toHaveAttribute(
          'data-size-ok',
          'true',
          { timeout: 15_000 },
        );
        const w = await playerWin(app);
        // Real OS fullscreen, exactly on the display: no frame, no offset, no overflow.
        expect(w.fullScreen).toBe(true);
        expect(w.bounds).toEqual(w.display);
        expect(w.content).toEqual(w.display);
        const [mw, mh] = (await canvas.getAttribute('data-measured'))!.split('x').map(Number);
        expect(coversDisplay(w.geometry, { widthPx: mw!, heightPx: mh! })).toBe(true);
        await expect(canvas).toHaveAttribute(
          'data-label',
          new RegExp(
            `Display ${mw} × ${mh} px · Windows scale ${Math.round(scale * 100)} % \\| ` +
              `Canvas ${mw} × ${mh} px — matches the display`,
          ),
        );
        await expect(dm.getByTestId('output-size')).toHaveAttribute('data-ok', 'true');
        return;
      }

      // Linux/Xvfb: whatever size we got, it is reported truthfully.
      expect(display.scaleFactor).toBeCloseTo(scale, 5);
      await player.waitForTimeout(1000); // let the size check settle
      const measured = (await canvas.getAttribute('data-measured'))!;
      const [mw, mh] = measured.split('x').map(Number);
      const w = await playerWin(app);
      const ok = coversDisplay(w.geometry, { widthPx: mw!, heightPx: mh! });
      await expect(canvas).toHaveAttribute('data-size-ok', String(ok));
      await expect(canvas).toHaveAttribute(
        'data-label',
        new RegExp(
          `\\| Canvas ${mw} × ${mh} px — ${ok ? 'matches the display' : 'DOES NOT MATCH THE DISPLAY'}`,
        ),
      );
      await expect(dm.getByTestId('output-size')).toHaveAttribute('data-ok', String(ok));
    } finally {
      await app.close();
      cleanup();
    }
  });
}
