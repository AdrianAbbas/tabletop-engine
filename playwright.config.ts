import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'off' },
  // Screenshot baselines are shared by the projects below (no project name in the file name).
  snapshotPathTemplate:
    '{testDir}/{testFileDir}/{testFileName}-snapshots/{arg}{-snapshotSuffix}{ext}',
  projects: [
    { name: 'app', testIgnore: /frame-rate\.spec\.ts/ },
    // Frame timing needs a quiet machine: CI renders in software on 2 cores, and a parallel test
    // (e.g. the 4K benchmark, or full-screen pixel scans) slows every window's frame clock. These
    // run on their own, after all other tests, one at a time.
    { name: 'timing', testMatch: /frame-rate\.spec\.ts/, dependencies: ['app'] },
  ],
});
