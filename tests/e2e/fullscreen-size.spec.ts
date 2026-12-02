import { expect, test } from '@playwright/test';
import { coversDisplay } from '../../apps/desktop/src/shared/output-size';
import { launch, makeUserDataDir, playerWindow } from './helpers';

/**
 * Regression test for the M1.2 physical check: on Windows the fullscreen
 * player window came out 1934 × 1087 on a 1920 × 1080 display (Windows'
 * invisible resize borders were counted into it). The drawable area must be
 * exactly the display's real pixel size at every Windows scale setting.
 *
 * CI machines have one screen, so the test hook lets the player window go
 * fullscreen on the DM's display. Scale settings are simulated with
 * Chromium's --force-device-scale-factor. Real mixed-scale multi-monitor
 * setups are covered by the unit tests and docs/testing/M1.3-physical.md.
 *
 * The exact-size assertions run on Windows (the shipping platform, with the
 * real Windows window manager). Linux CI runs under Xvfb with no window
 * manager, where X11 keeps a screen-sized window at 1919 × 1079 whatever we
 * ask; there the test only checks that the mismatch is reported, in red.
 */
const exact = process.platform === 'win32';
for (const scale of [1, 1.25, 1.5]) {
  test(`fullscreen player canvas exactly matches the display at ${scale * 100} % scale`, async () => {
    const data = makeUserDataDir();
    const { app, dm } = await launch(data.dir, {
      args: scale === 1 ? [] : [`--force-device-scale-factor=${scale}`],
      env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1' },
    });
    try {
      const display = await dm.evaluate(async () => {
        const s = await window.tabletop.displays.getState();
        return s.displays.find((d) => d.primary) ?? s.displays[0]!;
      });
      expect(display.scaleFactor).toBeCloseTo(scale, 5);
      await dm.evaluate((id) => window.tabletop.displays.select(id), display.id);
      const player = await playerWindow(app);
      const canvas = player.getByTestId('player-output');

      if (!exact) {
        // Whatever size we got, the pattern and the DM window must report it truthfully.
        await expect(canvas).toHaveAttribute('data-measured', /^\d+x\d+$/, { timeout: 15_000 });
        const measured = (await canvas.getAttribute('data-measured'))!;
        const ok = measured === `${display.widthPx}x${display.heightPx}`;
        await expect(canvas).toHaveAttribute('data-size-ok', String(ok));
        const [mw, mh] = measured.split('x');
        await expect(canvas).toHaveAttribute(
          'data-label',
          new RegExp(
            `Display ${display.widthPx} × ${display.heightPx} px .* \\| Canvas ${mw} × ${mh} px — ` +
              (ok ? 'matches the display' : 'DOES NOT MATCH THE DISPLAY'),
          ),
        );
        await expect(dm.getByTestId('output-size')).toHaveAttribute('data-ok', String(ok));
        return;
      }
      await expect(canvas).toHaveAttribute('data-size-ok', 'true', { timeout: 15_000 });
      const measured = (await canvas.getAttribute('data-measured'))!.split('x').map(Number);
      const g = await app.evaluate(({ screen }) => {
        const d = screen.getPrimaryDisplay();
        return { dipWidth: d.size.width, dipHeight: d.size.height, scaleFactor: d.scaleFactor };
      });
      expect(coversDisplay(g, { widthPx: measured[0]!, heightPx: measured[1]! })).toBe(true);
      await expect(canvas).toHaveAttribute(
        'data-label',
        new RegExp(
          `Display ${measured[0]} × ${measured[1]} px · Windows scale ${Math.round(scale * 100)} % \\| ` +
            `Canvas ${measured[0]} × ${measured[1]} px — matches the display`,
        ),
      );
      // The DM window shows the same verdict.
      await expect(dm.getByTestId('output-size')).toHaveAttribute('data-ok', 'true');

      // And the OS window sits exactly at the display's corner (no frame offset).
      const fit = await app.evaluate(({ BrowserWindow, screen }) => {
        const win = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().includes('/player/'),
        )!;
        return { content: win.getContentBounds(), display: screen.getPrimaryDisplay().bounds };
      });
      expect({ x: fit.content.x, y: fit.content.y }).toEqual({
        x: fit.display.x,
        y: fit.display.y,
      });
    } finally {
      await app.close();
      data.cleanup();
    }
  });
}
