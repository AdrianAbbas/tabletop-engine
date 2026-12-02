import { test } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';
test.setTimeout(40_000);
for (const variant of ['A', 'B', 'C', 'D', 'E']) {
  test(`variant ${variant}`, async () => {
    const data = makeUserDataDir();
    const { app, dm } = await launch(data.dir, {
      env: { TABLETOP_E2E_ALLOW_DM_DISPLAY: '1', DBG_VARIANT: variant },
    });
    const id = await dm.evaluate(async () => (await window.tabletop.displays.getState()).displays[0]!.id);
    await dm.evaluate((i) => window.tabletop.displays.select(i), id);
    const player = await playerWindow(app);
    await player.waitForTimeout(2500);
    const pid = app.process().pid;
    const after = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('/player/'))!;
      return { b: w.getBounds(), c: w.getContentBounds(), fs: w.isFullScreen(), physWin: screen.dipToScreenRect(w, w.getBounds()), disp: screen.getPrimaryDisplay().bounds };
    });
    const r = await player.evaluate(() => ({ iw: innerWidth, ih: innerHeight, m: document.getElementById('output')!.dataset['measured'] }));
    console.log('PROBE', variant, JSON.stringify({ after, r }));
    await Promise.race([app.close(), new Promise((res) => setTimeout(res, 5000))]);
    try { if (pid) process.kill(pid); } catch { /* gone */ }
    data.cleanup();
  });
}
