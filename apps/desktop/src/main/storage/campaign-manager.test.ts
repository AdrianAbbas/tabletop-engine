import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCampaignState } from '@tabletop/core';
import { afterEach, describe, expect, it } from 'vitest';
import type { CampaignInfo } from '../../shared/api';
import { AssetStore } from '../asset-store';
import { Engine } from '../engine';
import { CampaignManager, folderNameFor, uniqueFolder } from './campaign-manager';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(root = mkdtempSync(join(tmpdir(), 'tabletop-manager-'))) {
  dirs.push(root);
  const engine = new Engine(createCampaignState({ id: 'placeholder', name: 'placeholder' }));
  const assets = new AssetStore();
  const infos: CampaignInfo[] = [];
  const manager = new CampaignManager({
    engine,
    assets,
    recentsFile: join(root, 'campaigns.json'),
    campaignsRoot: join(root, 'Campaigns'),
    onInfo: (i) => infos.push(i),
  });
  return { root, engine, assets, manager, infos };
}

describe('folderNameFor', () => {
  it('makes names that are valid folder names on Windows', () => {
    expect(folderNameFor('Curse: of/the "Moon"?')).toBe('Curse ofthe Moon');
    expect(folderNameFor('  trailing dots... ')).toBe('trailing dots');
    expect(folderNameFor('CON')).toBe('CON campaign');
    expect(folderNameFor('***')).toBe('Campaign');
    expect(folderNameFor('.hidden')).toBe('Campaign.hidden');
    expect(folderNameFor('x'.repeat(300))).toHaveLength(100);
  });

  it('numbers a folder that is already taken (ignoring case)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tabletop-unique-'));
    dirs.push(root);
    mkdirSync(join(root, 'Tomb'));
    mkdirSync(join(root, 'tomb (2)'));
    expect(await uniqueFolder(root, 'Tomb')).toBe(join(root, 'Tomb (3)'));
    expect(await uniqueFolder(root, 'Keep')).toBe(join(root, 'Keep'));
  });
});

describe('CampaignManager', () => {
  it('first launch: makes "My campaign" with one scene and remembers it', async () => {
    const { root, engine, manager, assets } = setup();
    const info = await manager.start();
    expect(info.open?.name).toBe('My campaign');
    expect(info.open?.dir).toBe(join(root, 'Campaigns', 'My campaign'));
    expect(engine.state.campaign.sceneIds).toHaveLength(1);
    expect(engine.state.campaign.activeSceneId).toBe(engine.state.campaign.sceneIds[0]);
    expect(assets.campaignAssetsDir).toBe(join(info.open!.dir, 'assets'));
    const recents = JSON.parse(readFileSync(join(root, 'campaigns.json'), 'utf8'));
    expect(recents.recent).toEqual([{ dir: info.open!.dir, name: 'My campaign' }]);
    await manager.close();
  });

  it('reopens the last campaign on the next launch, with its changes', async () => {
    const first = setup();
    await first.manager.start();
    const created = await first.manager.create('Second', null);
    first.engine.execute({ type: 'campaign.update', patch: { name: 'Second, renamed' } });
    await first.manager.close();

    const again = setup(first.root);
    dirs.pop(); // same root, cleaned once
    const info = await again.manager.start();
    expect(info.open?.dir).toBe(created.open?.dir);
    expect(info.open?.name).toBe('Second, renamed');
    expect(info.recent.map((r) => r.name)).toEqual(['Second, renamed', 'My campaign']);
    await again.manager.close();
  });

  it('skips a recent campaign whose folder is gone', async () => {
    const first = setup();
    await first.manager.start();
    const other = await first.manager.create('Gone soon', null);
    await first.manager.close();
    rmSync(other.open!.dir, { recursive: true });

    const again = setup(first.root);
    dirs.pop();
    const info = await again.manager.start();
    expect(info.open?.name).toBe('My campaign');
    await again.manager.close();
  });

  it('refuses to open a folder that is not a campaign', async () => {
    const { root, manager } = setup();
    await manager.start();
    await expect(manager.open(root)).rejects.toThrow(/not a campaign/);
    expect(manager.dir).toBe(join(root, 'Campaigns', 'My campaign'));
    await manager.close();
  });

  it('switching campaigns saves the one being left', async () => {
    const { engine, manager } = setup();
    const a = await manager.start();
    engine.execute({ type: 'campaign.update', patch: { name: 'Edited A' } });
    await manager.create('B', null);
    expect(existsSync(join(a.open!.dir, '.autosave'))).toBe(true);
    const reopened = await manager.open(a.open!.dir);
    expect(reopened.open?.name).toBe('Edited A');
    expect(reopened.recovered).toBe(0);
    await manager.close();
  });
});
