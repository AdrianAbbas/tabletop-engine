import { expect, test, type ElectronApplication } from '@playwright/test';
import { launch, makeUserDataDir, playerWindow } from './helpers';

const SECRET = 'DM-ONLY-SECRET';

/** Records everything the main process sends to the player window, at the IPC boundary. */
async function spyOnPlayerIpc(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) => {
    const g = globalThis as unknown as { __playerIpc: string[] };
    g.__playerIpc = [];
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes('/player/'),
    );
    if (!win) throw new Error('no player window');
    const wc = win.webContents;
    const send = wc.send.bind(wc);
    wc.send = (channel: string, ...args: unknown[]) => {
      g.__playerIpc.push(JSON.stringify([channel, ...args]));
      send(channel, ...args);
    };
  });
}

const allPlayerIpc = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { __playerIpc: string[] }).__playerIpc);
/** Everything sent to the player except preload hints (checked on their own). */
const playerIpc = async (app: ElectronApplication) =>
  (await allPlayerIpc(app)).filter((m) => !m.startsWith('["player:preload"'));

test('simulation mode shows the test pattern in a normal window', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    await expect(player).toHaveTitle('Tabletop Engine — Player (simulation)');
    await expect(dm.getByTestId('player-status')).toHaveAttribute('data-status', 'simulation');
    await expect(dm.getByTestId('simulation-badge')).toBeVisible();

    const canvas = player.getByTestId('player-output');
    await expect(canvas).toHaveAttribute(
      'data-label',
      /^TEST PATTERN \| Simulation window \| Canvas \d+ × \d+ px \| Grid: 96 px per inch \(ignores the table calibration\)$/,
    );
    // Nothing but player content: no cursor, no controls, no DM bridge.
    expect(await player.evaluate(() => getComputedStyle(document.body).cursor)).toBe('none');
    await expect(player.locator('button, input, select, a')).toHaveCount(0);
    expect(await player.evaluate(() => typeof (window as { tabletop?: unknown }).tabletop)).toBe(
      'undefined',
    );
    expect(await player.evaluate(() => Object.keys(window.tabletopPlayer).sort())).toEqual([
      'onBenchmark',
      'onOutputInfo',
      'onPayload',
      'onPreload',
      'reportBenchmark',
      'reportMeasuredSize',
    ]);
    // Simulation has no display to match, so no size verdict.
    await expect(canvas).toHaveAttribute('data-size-ok', 'unknown');
    const box = await player.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    expect(box.w).toBeGreaterThan(100);

    // Closing the simulation window turns simulation off.
    await player.close();
    await expect(dm.getByTestId('player-status')).toHaveAttribute('data-status', 'off');
    await expect(dm.getByRole('checkbox', { name: /Simulation mode/ })).not.toBeChecked();
  } finally {
    await app.close();
    data.cleanup();
  }
});

test('the simulation choice is remembered across launches', async () => {
  const data = makeUserDataDir();
  try {
    const first = await launch(data.dir);
    await first.dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    await playerWindow(first.app);
    await first.app.close();

    const second = await launch(data.dir);
    try {
      const player = await playerWindow(second.app);
      await expect(player).toHaveTitle('Tabletop Engine — Player (simulation)');
      await expect(second.dm.getByRole('checkbox', { name: /Simulation mode/ })).toBeChecked();
    } finally {
      await second.app.close();
    }
  } finally {
    data.cleanup();
  }
});

test('the player window never receives DM-only data or unpublished edits', async () => {
  const data = makeUserDataDir();
  const { app, dm } = await launch(data.dir);
  try {
    await dm.getByRole('checkbox', { name: /Simulation mode/ }).check();
    const player = await playerWindow(app);
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-revision', '0');
    await spyOnPlayerIpc(app);

    // Build a scene full of DM-only data through the real DM bridge.
    await dm.evaluate(async (secret) => {
      const t = window.tabletop.engine;
      const scene = {
        schemaVersion: 2,
        id: 's1',
        folderId: null,
        name: `${secret} scene name`,
        notes: `${secret}: the innkeeper is the dragon`,
        backgroundColor: '#102030',
        grid: {
          type: 'square',
          sizeMm: 25.4,
          originMm: { x: 0, y: 0 },
          color: '#000000',
          opacity: 0.5,
          lineWidthMm: 0.5,
        },
        layers: {
          background: { visible: true, opacity: 1 },
          map: { visible: true, opacity: 1 },
          foreground: { visible: false, opacity: 1 },
        },
        maps: [],
        fog: { enabled: true, initial: 'hidden', operations: [] },
      };
      const map = (id: string, extra: object) => ({
        id,
        name: `${secret} ${id}`,
        layer: 'map',
        media: 'image',
        asset: `${id}.webp`,
        centerMm: { x: 0, y: 0 },
        widthMm: 100,
        heightMm: 100,
        rotationDeg: 0,
        opacity: 1,
        visible: true,
        loop: false,
        ...extra,
      });
      await t.execute({ type: 'scene.create', scene });
      await t.execute({ type: 'scene.setActive', sceneId: 's1' });
      await t.execute({ type: 'map.add', sceneId: 's1', map: map('visible', {}) });
      await t.execute({
        type: 'map.add',
        sceneId: 's1',
        map: map('hidden', { visible: false, asset: `${secret}.webp` }),
      });
      await t.execute({
        type: 'map.add',
        sceneId: 's1',
        map: map('fg', { layer: 'foreground', asset: `${secret}-fg.webp` }),
      });
    }, SECRET);

    // Nothing reaches the players before the DM publishes…
    expect(await playerIpc(app)).toEqual([]);
    // …except preload hints (ADR 0013): file ids of visible maps on visible layers, nothing else.
    const hints = (await allPlayerIpc(app)).filter((m) => m.startsWith('["player:preload"'));
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.join('\n')).not.toContain(SECRET);
    for (const h of hints) {
      const [, list] = JSON.parse(h) as [string, object[]];
      for (const item of list) expect(Object.keys(item).sort()).toEqual(['asset', 'loop']);
    }
    expect(JSON.parse(hints.at(-1)!)).toEqual([
      'player:preload',
      [{ asset: 'visible.webp', loop: false }],
    ]);

    await dm.evaluate(() => window.tabletop.engine.publish());
    await expect(player.getByTestId('player-output')).toHaveAttribute('data-revision', '1');

    // An edit after publishing stays with the DM.
    const snap = await dm.evaluate(async (secret) => {
      await window.tabletop.engine.execute({
        type: 'scene.update',
        sceneId: 's1',
        patch: { backgroundColor: '#ff0000', notes: `${secret} later` },
      });
      return window.tabletop.engine.getSnapshot();
    }, SECRET);
    expect(snap.hasUnpublishedChanges).toBe(true);

    const sent = await playerIpc(app);
    expect(sent).toHaveLength(1);
    expect(sent.join('\n')).not.toContain(SECRET);
    const [channel, payload] = JSON.parse(sent[0]!) as [
      string,
      { revision: number; scene: { id: string; backgroundColor: string; maps: { id: string }[] } },
    ];
    expect(channel).toBe('player:payload');
    expect(payload.revision).toBe(1);
    expect(payload.scene.id).toBe('s1');
    expect(payload.scene.backgroundColor).toBe('#102030');
    expect(payload.scene.maps.map((m) => m.id)).toEqual(['visible']);

    // What the player page itself holds is the same filtered payload.
    const held = await player.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const off = window.tabletopPlayer.onPayload((p) => {
            resolve(JSON.stringify(p));
            off();
          });
        }),
    );
    expect(held).not.toContain(SECRET);
    expect(JSON.parse(held)).toEqual(payload);

    // The player can't reach DM channels.
    const blocked = await player.evaluate(() => typeof (window as { require?: unknown }).require);
    expect(blocked).toBe('undefined');
  } finally {
    await app.close();
    data.cleanup();
  }
});
