import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

const mainEntry = fileURLToPath(new URL('../../apps/desktop/out/main/index.js', import.meta.url));

/** A fresh settings folder per test, so remembered choices don't leak between tests. */
export function makeUserDataDir(): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'tabletop-e2e-'));
  return {
    dir,
    cleanup: () => {
      try {
        // Windows: Chromium helper processes of a killed app can hold files for a moment.
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch (e) {
        console.warn(`could not remove ${dir} (left for the OS to clean up):`, e);
      }
    },
  };
}

export async function launch(
  userDataDir: string,
  opts: { args?: string[]; env?: Record<string, string> } = {},
): Promise<{ app: ElectronApplication; dm: Page }> {
  const args = [...(opts.args ?? []), mainEntry];
  // Chromium refuses to sandbox as root (CI containers); harmless elsewhere.
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  const app = await electron.launch({
    args,
    env: { ...process.env, TABLETOP_USER_DATA: userDataDir, ...opts.env },
  });
  const dm = await app.firstWindow();
  await dm.waitForLoadState('domcontentloaded');
  return { app, dm };
}

/** Waits for the player window (the one whose URL is the player page). */
export async function playerWindow(app: ElectronApplication): Promise<Page> {
  const existing = app.windows().find((w) => w.url().includes('/player/'));
  if (existing) return existing;
  const page = await app.waitForEvent('window', { predicate: (w) => w.url().includes('/player/') });
  await page.waitForLoadState('domcontentloaded');
  return page;
}
