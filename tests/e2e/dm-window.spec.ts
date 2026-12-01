import { fileURLToPath } from 'node:url';
import { _electron as electron, expect, test } from '@playwright/test';

const mainEntry = fileURLToPath(new URL('../../apps/desktop/out/main/index.js', import.meta.url));

test('app launches and opens an empty DM window', async () => {
  const args = [mainEntry];
  // Chromium refuses to sandbox as root (CI containers); harmless elsewhere.
  if (process.platform === 'linux') args.unshift('--no-sandbox');

  const app = await electron.launch({ args });
  try {
    const win = await app.firstWindow();
    await expect(win).toHaveTitle('Tabletop Engine — DM');
    await expect(win.getByTestId('dm-window')).toBeVisible();
    await expect(win.getByRole('heading', { name: 'Tabletop Engine' })).toBeVisible();
    // Empty shell: no controls exist yet, so none may be shown (no dead buttons).
    await expect(win.locator('button, input, select, a')).toHaveCount(0);
    expect(app.windows()).toHaveLength(1);
  } finally {
    await app.close();
  }
});
