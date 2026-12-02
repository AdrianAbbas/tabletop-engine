import { test } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';
for (const scale of [1, 1.25, 1.5, 1.75]) {
  test(`probe ${scale}`, async () => {
    const data = makeUserDataDir();
    const { app, dm } = await launch(data.dir, {
      args: scale === 1 ? [] : [`--force-device-scale-factor=${scale}`],
      env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1' },
    });
    const before = await app.evaluate(({ screen }) => {
      const d = screen.getPrimaryDisplay();
      let phys: unknown = null;
      try { phys = screen.dipToScreenRect(null, d.bounds); } catch (e) { phys = String(e); }
      return { bounds: d.bounds, size: d.size, sf: d.scaleFactor, nativeOrigin: (d as unknown as { nativeOrigin?: unknown }).nativeOrigin, workArea: d.workArea, phys };
    });
    const id = await dm.evaluate(async () => (await window.tabletop.displays.getState()).displays[0]!.id);
    await dm.evaluate((i) => window.tabletop.displays.select(i), id);
    const player = await playerWindow(app);
    await player.waitForTimeout(3000);
    const after = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('/player/'))!;
      let physWin: unknown = null;
      try { physWin = screen.dipToScreenRect(w, w.getBounds()); } catch (e) { physWin = String(e); }
      return { b: w.getBounds(), c: w.getContentBounds(), fs: w.isFullScreen(), top: w.isAlwaysOnTop(), physWin };
    });
    const r = await player.evaluate(() => ({ sw: screen.width, sh: screen.height, dpr: devicePixelRatio, iw: innerWidth, ih: innerHeight, label: document.getElementById('output')!.dataset['label'], m: document.getElementById('output')!.dataset['measured'] }));
    console.log('PROBE', scale, JSON.stringify({ before, after, r }));
    await app.close();
    data.cleanup();
  });
}
