import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';

/** Campaign storage (roadmap 1.6). Campaigns live in <userData>/Documents during tests. */

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/maps/${name}`, import.meta.url));
const campaignsRoot = (userData: string) =>
  join(userData, 'Documents', 'Tabletop Engine', 'Campaigns');

/** Makes the next open-file/folder dialog answer `path`. */
async function answerOpen(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as never;
  }, path);
}
async function answerSave(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as never;
  }, path);
}

async function addMap(app: ElectronApplication, dm: Page, file: string, name = file) {
  await answerOpen(app, file);
  await dm.getByRole('button', { name: 'Add map…' }).click();
  // Generous: on Windows the first copy into a brand-new campaign folder can be slow (virus scan).
  await expect(dm.getByTestId('map-list').locator('li', { hasText: name })).toBeVisible({
    timeout: 20_000,
  });
}

/** Like Task Manager's "End task": the whole process tree at once, no chance to save. */
async function killHard(app: ElectronApplication) {
  const pid = app.process().pid!;
  const closed = app.waitForEvent('close').catch(() => {});
  if (process.platform === 'win32') execSync(`taskkill /F /T /PID ${pid}`, { stdio: 'ignore' });
  else app.process().kill('SIGKILL');
  await closed;
}

/**
 * A killed app's helper processes can live on for a moment and still hold the
 * single-instance lock (the new app then quits at once): try again shortly.
 */
async function relaunchAfterKill(dir: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await launch(dir);
    } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const scenes = (dm: Page) => dm.getByTestId('scene-list').locator('.scene-button');
const activeScene = (dm: Page) => dm.locator('.scene-button[aria-current="true"]');

test('a killed app loses nothing: edits come back on the next launch', async () => {
  const data = makeUserDataDir();
  const tmp = mkdtempSync(join(tmpdir(), 'tabletop-map-'));
  try {
    let { app, dm } = await launch(data.dir);
    await expect(dm.getByTestId('campaign-name')).toHaveText('My campaign');
    // The map is copied into the campaign, so the original can go away.
    const original = join(tmp, 'my map.png');
    copyFileSync(fixture('quadrants.png'), original);
    await addMap(app, dm, original, 'my map.png');
    await dm.getByRole('button', { name: 'New scene' }).click();
    await expect(activeScene(dm)).toHaveText('Scene 2');
    await dm.getByRole('button', { name: 'Rename scene' }).click();
    await dm.getByRole('textbox', { name: /Rename scene/ }).fill('Dragon lair');
    await dm.keyboard.press('Enter');
    await expect(activeScene(dm)).toHaveText('Dragon lair');

    // Kill it hard well inside the 2 s autosave pause: only the journal has these edits.
    await dm.waitForTimeout(300);
    await killHard(app);
    rmSync(original);

    ({ app, dm } = await relaunchAfterKill(data.dir));
    try {
      await expect(dm.getByTestId('campaign-name')).toHaveText('My campaign');
      await expect(dm.getByTestId('recovery-banner')).toBeVisible();
      await expect(scenes(dm)).toHaveText(['Scene 1', 'Dragon lair']);
      await expect(activeScene(dm)).toHaveText('Dragon lair');
      await dm.getByTestId('recovery-banner').getByRole('button', { name: 'OK' }).click();
      await expect(dm.getByTestId('recovery-banner')).toHaveCount(0);

      // The campaign folder on disk: campaign.json, scenes/, assets/ with the copied map.
      const dir = join(campaignsRoot(data.dir), 'My campaign');
      expect(readdirSync(dir).sort()).toEqual(
        expect.arrayContaining(['assets', 'campaign.json', 'scenes']),
      );
      expect(readdirSync(join(dir, 'assets'))).toEqual([
        expect.stringMatching(/^[0-9a-f]{64}\.png$/),
      ]);
      expect(readdirSync(join(dir, 'scenes'))).toHaveLength(2);

      // The copied map still shows on the table although the original file is gone.
      await scenes(dm).filter({ hasText: 'Scene 1' }).click();
      await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
      const player = await playerWindow(app);
      await dm.getByRole('button', { name: 'Publish to players' }).click();
      await expect(player.getByTestId('player-output')).toHaveAttribute('data-loaded-maps', '1');
      await expect(player.getByTestId('player-output')).toHaveAttribute('data-map-errors', '');
    } finally {
      await app.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    data.cleanup();
  }
});

test('campaigns: new, open from the recent list, and the last one reopens on launch', async () => {
  const data = makeUserDataDir();
  try {
    let { app, dm } = await launch(data.dir);
    await expect(dm.getByTestId('campaign-name')).toHaveText('My campaign');

    await dm.getByRole('button', { name: 'New campaign…' }).click();
    await expect(dm.getByTestId('new-campaign-location')).toContainText(campaignsRoot(data.dir));
    await dm.getByRole('textbox', { name: 'Campaign name' }).fill('Curse: of/the "Moon"');
    await dm.getByRole('button', { name: 'Create campaign' }).click();
    await expect(dm.getByTestId('campaign-name')).toHaveText('Curse: of/the "Moon"');
    // A folder name that works on Windows.
    const dir = join(campaignsRoot(data.dir), 'Curse ofthe Moon');
    expect(existsSync(join(dir, 'campaign.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'campaign.json'), 'utf8')).name).toBe(
      'Curse: of/the "Moon"',
    );
    await expect(scenes(dm)).toHaveText(['Scene 1']);

    // Back to the first campaign through the recent list.
    await dm.getByRole('button', { name: 'Open campaign…' }).click();
    const recent = dm.getByTestId('recent-list');
    await expect(recent.getByRole('button')).toHaveText(['Curse: of/the "Moon"', 'My campaign']);
    await recent.getByRole('button', { name: 'My campaign' }).click();
    await expect(dm.getByTestId('campaign-name')).toHaveText('My campaign');

    // Open by folder (Browse…).
    await dm.getByRole('button', { name: 'Open campaign…' }).click();
    await answerOpen(app, dir);
    await dm.getByRole('button', { name: 'Browse for a campaign folder…' }).click();
    await expect(dm.getByTestId('campaign-name')).toHaveText('Curse: of/the "Moon"');
    await dm.getByRole('button', { name: 'New scene' }).click();
    await expect(scenes(dm)).toHaveText(['Scene 1', 'Scene 2']);
    await app.close();

    ({ app, dm } = await launch(data.dir));
    try {
      await expect(dm.getByTestId('campaign-name')).toHaveText('Curse: of/the "Moon"');
      await expect(scenes(dm)).toHaveText(['Scene 1', 'Scene 2']);
      // A normal close saved everything: nothing to recover.
      await expect(dm.getByTestId('recovery-banner')).toHaveCount(0);
    } finally {
      await app.close();
    }
  } finally {
    data.cleanup();
  }
});

test('scenes: create, rename, duplicate, folders, delete with confirmation; players change only on Publish', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-revision', '1');
    await expect(dm.getByTestId('on-table-badge')).toHaveCount(1);

    await dm.getByRole('button', { name: 'Rename scene' }).click();
    await dm.getByRole('textbox', { name: /Rename scene/ }).fill('Tavern');
    await dm.keyboard.press('Enter');
    await dm.getByRole('button', { name: 'Duplicate scene' }).click();
    await expect(scenes(dm)).toHaveText(['Tavern', 'Tavern (copy)']);
    await expect(activeScene(dm)).toHaveText('Tavern (copy)');
    await dm.getByRole('button', { name: 'New scene' }).click();
    await expect(scenes(dm)).toHaveText(['Tavern', 'Tavern (copy)', 'Scene 3']);

    // Folders: new (named right away), move a scene in, rename.
    await dm.getByRole('button', { name: 'New folder' }).click();
    await dm.getByRole('textbox', { name: /Rename folder/ }).fill('Act 1');
    await dm.keyboard.press('Enter');
    await dm.getByRole('combobox', { name: 'Folder' }).selectOption({ label: 'Act 1' });
    const folder = dm.getByTestId('scene-folder');
    await expect(folder).toContainText('Act 1');
    await expect(folder.locator('.scene-button')).toHaveText(['Scene 3']);
    await dm.getByRole('button', { name: 'Rename folder Act 1' }).click();
    await dm.getByRole('textbox', { name: /Rename folder/ }).fill('Act One');
    await dm.keyboard.press('Enter');
    await expect(folder).toContainText('Act One');

    // Switching scenes changes nothing for the players.
    await scenes(dm).filter({ hasText: 'Tavern (copy)' }).click();
    await expect(activeScene(dm)).toHaveText('Tavern (copy)');
    await expect(out).toHaveAttribute('data-revision', '1');

    // Delete asks first; Cancel keeps it.
    await dm.getByRole('button', { name: 'Delete scene…' }).click();
    const confirm = dm.getByRole('alertdialog');
    await expect(confirm).toContainText('Tavern (copy)');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(scenes(dm)).toHaveCount(3);
    await dm.getByRole('button', { name: 'Delete scene…' }).click();
    await dm.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(scenes(dm)).toHaveText(['Scene 3', 'Tavern']);
    // Deleting a folder keeps its scenes.
    await dm.getByRole('button', { name: 'Delete folder Act One' }).click();
    await dm.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(dm.getByTestId('scene-folder')).toHaveCount(0);
    await expect(scenes(dm)).toHaveText(['Tavern', 'Scene 3']);
    // Undo brings the folder back.
    await dm.keyboard.press('Control+z');
    await expect(dm.getByTestId('scene-folder')).toHaveCount(1);

    await expect(out).toHaveAttribute('data-revision', '1');
    await scenes(dm).filter({ hasText: 'Scene 3' }).click();
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-revision', '2');
    await expect(dm.locator('.scene-row', { has: dm.getByTestId('on-table-badge') })).toContainText(
      'Scene 3',
    );
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('export and import a campaign and a single scene as .zip', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  const tmp = mkdtempSync(join(tmpdir(), 'tabletop-zip-'));
  try {
    await addMap(app, dm, fixture('quadrants.webp'), 'quadrants.webp');
    await dm.getByRole('button', { name: 'Rename scene' }).click();
    await dm.getByRole('textbox', { name: /Rename scene/ }).fill('Crypt');
    await dm.keyboard.press('Enter');

    const sceneZip = join(tmp, 'crypt.zip');
    await answerSave(app, sceneZip);
    await dm.getByRole('button', { name: 'Export scene…' }).click();
    await expect(dm.getByTestId('scenes-panel').getByRole('status')).toContainText('crypt.zip');
    const campaignZip = join(tmp, 'campaign.zip');
    await answerSave(app, campaignZip);
    await dm.getByRole('button', { name: 'Export campaign…' }).click();
    await expect(dm.getByTestId('campaign-notice')).toContainText('campaign.zip');

    // Import the campaign: it becomes a new campaign folder, opened at once.
    await answerOpen(app, campaignZip);
    await dm.getByRole('button', { name: 'Import campaign…' }).click();
    await expect
      .poll(() => readdirSync(campaignsRoot(data.dir)).sort())
      .toEqual(['My campaign', 'My campaign (2)']);
    await expect(dm.getByTestId('campaign-name')).toHaveAttribute(
      'title',
      join(campaignsRoot(data.dir), 'My campaign (2)'),
    );
    await expect(scenes(dm)).toHaveText(['Crypt']);
    await expect(dm.getByTestId('map-list')).toContainText('quadrants.webp');
    expect(readdirSync(join(campaignsRoot(data.dir), 'My campaign (2)', 'assets'))).toHaveLength(1);

    // Import the scene into it: a second "Crypt" with its map.
    await answerOpen(app, sceneZip);
    await dm.getByRole('button', { name: 'Import scene…' }).click();
    await expect(scenes(dm)).toHaveText(['Crypt', 'Crypt']);
    await expect(dm.getByTestId('map-list')).toContainText('quadrants.webp');

    // A campaign zip offered as a scene is refused with a clear message.
    await answerOpen(app, campaignZip);
    await dm.getByRole('button', { name: 'Import scene…' }).click();
    await expect(dm.getByTestId('scenes-panel').getByRole('alert')).toContainText('whole campaign');
  } finally {
    await app.close();
    rmSync(tmp, { recursive: true, force: true });
    data.cleanup();
  }
});

test('a preloaded scene switch takes under 200 ms', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    const out = player.getByTestId('player-output');
    await addMap(app, dm, fixture('quadrants.png'), 'quadrants.png');
    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-loaded-maps', '1');

    // Next scene, with a different map. While the DM edits it, the player loads it off screen.
    await dm.getByRole('button', { name: 'New scene' }).click();
    await addMap(app, dm, fixture('quadrants-vp9.webm'), 'quadrants-vp9.webm');
    await expect(out).toHaveAttribute('data-cached-maps', '1');
    await dm.waitForTimeout(500); // let the preloaded video finish loading

    await dm.getByRole('button', { name: 'Publish to players' }).click();
    await expect(out).toHaveAttribute('data-switch-fresh-loads', '0');
    const ms = Number(await out.getAttribute('data-switch-ms'));
    expect(ms).toBeLessThan(200);
    await expect(out).toHaveAttribute('data-loaded-maps', '1');

    // The DM preview: switching back to the neighbouring scene loads nothing either.
    const viewport = dm.getByTestId('map-viewport').locator('.viewport-canvas');
    await scenes(dm).filter({ hasText: 'Scene 1' }).click();
    await expect(viewport).toHaveAttribute('data-switch-fresh-loads', '0');
    expect(Number(await viewport.getAttribute('data-switch-ms'))).toBeLessThan(200);
  } finally {
    await app.close();
    data.cleanup();
  }
});
