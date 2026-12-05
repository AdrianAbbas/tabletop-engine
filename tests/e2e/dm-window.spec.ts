import { expect, test } from '@playwright/test';
import { launch, makeUserDataDir } from './helpers';

test('app launches with the DM window and the player-display controls', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await expect(dm).toHaveTitle('Tabletop Engine — DM');
    await expect(dm.getByTestId('dm-window')).toBeVisible();
    await expect(dm.getByRole('heading', { name: 'Tabletop Engine' })).toBeVisible();

    const panel = dm.getByTestId('player-display-panel');
    await expect(panel).toBeVisible();
    const select = panel.getByRole('combobox');
    // "None" + every connected display, listed by name and resolution.
    const options = select.locator('option');
    await expect(options.first()).toHaveText('None');
    const count = await options.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < count; i++) {
      await expect(options.nth(i)).toHaveText(/.+ — \d+ × \d+/);
    }
    // The display holding the DM window can't be chosen (it would cover the DM screen).
    await expect(select.locator('option', { hasText: 'DM window is here' })).toBeDisabled();

    await expect(dm.getByTestId('player-status')).toHaveAttribute('data-status', 'off');
    await expect(dm.getByTestId('simulation-badge')).toHaveCount(0);
    // A first launch makes a campaign with one empty scene, ready for a map.
    await expect(dm.getByTestId('campaign-name')).toHaveText('My campaign');
    // Only real controls (no placeholders): campaign bar, scenes, maps, layers,
    // publish, fog, grid, player display, test pattern, benchmark and the
    // viewport's rotate/fit buttons.
    const names = await dm
      .locator('button, input, select, a')
      .evaluateAll((els) =>
        els.map((e) =>
          (
            e.getAttribute('aria-label') ??
            e.closest('label')?.querySelector('span')?.textContent ??
            e.textContent ??
            ''
          ).trim(),
        ),
      );
    expect(names.map((n) => n.replace(/\s+/g, ' ').slice(0, 30).trim()).sort()).toEqual(
      [
        'New campaign…',
        'Open campaign…',
        'Export campaign…',
        'Import campaign…',
        'New scene',
        'New folder',
        'Import scene…',
        'Scene 1',
        'Rename scene',
        'Duplicate scene',
        'Export scene…',
        'Delete scene…',
        'Add map…',
        'Add sample image map',
        'Add sample video map',
        'Background',
        'Map',
        'Foreground',
        'Publish to players',
        'Fog of war on',
        'Auto-publish fog (live play)',
        'Undo',
        'Redo',
        'Grid type',
        'Square size (inches)',
        'Grid colour',
        'Grid opacity: 50 %',
        'Line width (mm)',
        'Show the player window on',
        'Simulation mode — show the pla',
        'Show test pattern (instead of',
        'Run benchmark (60 s)',
        '⟲ Rotate left',
        '⟳ Rotate right',
        'Fit table',
      ].sort(),
    );
    // No player window until a display or simulation is chosen.
    expect(app.windows()).toHaveLength(1);
  } finally {
    await app.close();
    data.cleanup();
  }
});
