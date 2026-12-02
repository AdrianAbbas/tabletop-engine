import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

/**
 * Electron 45 downloads its binary the first time `require('electron')` runs.
 * Do that once here, before the test workers start, so parallel workers don't
 * race each other downloading it ("Process failed to launch!").
 */
export default function globalSetup(): void {
  const require = createRequire(new URL('../../apps/desktop/package.json', import.meta.url));
  const binary = require('electron') as unknown as string;
  if (!existsSync(binary)) throw new Error(`Electron binary missing after download: ${binary}`);
}
