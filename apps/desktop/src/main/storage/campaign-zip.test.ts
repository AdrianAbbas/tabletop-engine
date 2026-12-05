import { createHash } from 'node:crypto';
import {
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createCampaignState, createScene, type CampaignState, type MapItem } from '@tabletop/core';
import yazl from 'yazl';
import { afterEach, describe, expect, it } from 'vitest';
import { CampaignStore } from './campaign-store';
import {
  exportCampaignZip,
  exportSceneZip,
  importCampaignZip,
  importSceneZip,
  zipKind,
} from './campaign-zip';

const dirs: string[] = [];
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'tabletop-zip-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const PNG = Buffer.from('not really a png, but bytes are bytes');
const ASSET = `${createHash('sha256').update(PNG).digest('hex')}.png`;

function map(asset: string): MapItem {
  return {
    id: 'm1',
    name: 'Crypt map',
    layer: 'map',
    media: 'image',
    asset,
    centerMm: { x: 0, y: 0 },
    widthMm: 100,
    heightMm: 100,
    rotationDeg: 0,
    opacity: 1,
    visible: true,
    loop: false,
  };
}

async function campaign(): Promise<{ dir: string; state: CampaignState }> {
  const dir = join(temp(), 'Campaign');
  const s = createCampaignState({ id: 'c', name: 'Zip test' });
  const scene = { ...createScene({ id: 's1', name: 'Crypt' }), maps: [map(ASSET)] };
  const state: CampaignState = {
    campaign: { ...s.campaign, sceneIds: ['s1'], activeSceneId: 's1' },
    scenes: { s1: scene },
  };
  await CampaignStore.create(dir, state);
  writeFileSync(join(dir, 'assets', ASSET), PNG);
  return { dir, state };
}

async function writeRawZip(file: string, entries: Record<string, string | Buffer>) {
  const zip = new yazl.ZipFile();
  for (const [name, data] of Object.entries(entries)) zip.addBuffer(Buffer.from(data), name);
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(file));
}

describe('campaign zip', () => {
  it('round-trips a campaign with its maps (and leaves the autosave folder out)', async () => {
    const { dir, state } = await campaign();
    const out = join(temp(), 'c.zip');
    expect(await exportCampaignZip(state, dir, out)).toEqual({ missingAssets: [] });
    expect(await zipKind(out)).toBe('campaign');
    const target = join(temp(), 'Imported');
    const imported = await importCampaignZip(out, target);
    expect(imported).toEqual(state);
    expect(readdirSync(target).sort()).toEqual(['assets', 'campaign.json', 'scenes']);
    expect(readFileSync(join(target, 'assets', ASSET))).toEqual(PNG);
    // The imported folder opens as a campaign.
    expect((await new CampaignStore(target).load()).state).toEqual(state);
  });

  it('round-trips a single scene', async () => {
    const { dir, state } = await campaign();
    const out = join(temp(), 's.zip');
    await exportSceneZip(state.scenes.s1!, dir, out);
    expect(await zipKind(out)).toBe('scene');
    const assets = join(temp(), 'assets');
    expect(await importSceneZip(out, assets)).toEqual(state.scenes.s1);
    expect(readdirSync(assets)).toEqual([ASSET]);
  });

  it('reports missing map files instead of failing', async () => {
    const { dir, state } = await campaign();
    rmSync(join(dir, 'assets', ASSET));
    const r = await exportCampaignZip(state, dir, join(temp(), 'c.zip'));
    expect(r.missingAssets).toEqual([ASSET]);
  });

  it('refuses a map file whose content does not match its name, leaving nothing behind', async () => {
    const { dir, state } = await campaign();
    writeFileSync(join(dir, 'assets', ASSET), 'tampered');
    const out = join(temp(), 'c.zip');
    await exportCampaignZip(state, dir, out);
    const parent = temp();
    await expect(importCampaignZip(out, join(parent, 'X'))).rejects.toThrow(/damaged/);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('refuses paths outside the target and extracts only known names', async () => {
    const { state } = await campaign();
    const out = join(temp(), 'evil.zip');
    await writeRawZip(out, {
      'campaign.json': JSON.stringify(state.campaign),
      'scenes/s1.json': JSON.stringify({ ...state.scenes.s1, maps: [] }),
      'aa/pwned.txt': 'x',
      'notes.exe': 'x',
    });
    // yazl refuses to write "../" names; patch one in, as a hostile zip would have it.
    const bytes = readFileSync(out);
    writeFileSync(
      out,
      Buffer.from(bytes.toString('latin1').replaceAll('aa/pwned.txt', '../pwned.txt'), 'latin1'),
    );
    const parent = temp();
    await expect(importCampaignZip(out, join(parent, 'T'))).rejects.toThrow(/relative path/);
    expect(readdirSync(parent)).toEqual([]);
    expect(readdirSync(join(parent, '..'))).not.toContain('pwned.txt');

    // Without the hostile entry, unknown files are simply not extracted.
    const extra = join(temp(), 'extra.zip');
    await writeRawZip(extra, {
      'campaign.json': JSON.stringify(state.campaign),
      'scenes/s1.json': JSON.stringify({ ...state.scenes.s1, maps: [] }),
      'notes.exe': 'x',
      'assets/not-a-hash.png': 'x',
    });
    const target = join(temp(), 'T');
    await importCampaignZip(extra, target);
    const files = readdirSync(target, { recursive: true }).map(String).sort();
    expect(files).toEqual(['assets', 'campaign.json', 'scenes', join('scenes', 's1.json')]);
  });

  it('refuses invalid documents and zips that are neither kind', async () => {
    const out = join(temp(), 'bad.zip');
    await writeRawZip(out, { 'campaign.json': '{"name": 5}' });
    await expect(importCampaignZip(out, join(temp(), 'T'))).rejects.toThrow();
    const other = join(temp(), 'other.zip');
    await writeRawZip(other, { 'readme.txt': 'hi' });
    expect(await zipKind(other)).toBeNull();
    await expect(importSceneZip(other, temp())).rejects.toThrow(/not a Tabletop Engine scene/);
  });

  it('accepts a zip whose files sit inside one top-level folder', async () => {
    const { state } = await campaign();
    const out = join(temp(), 'nested.zip');
    await writeRawZip(out, {
      'Zip test/campaign.json': JSON.stringify(state.campaign),
      'Zip test/scenes/s1.json': JSON.stringify({ ...state.scenes.s1, maps: [] }),
    });
    expect(await zipKind(out)).toBe('campaign');
    const target = join(temp(), 'T');
    mkdirSync(join(target, '..'), { recursive: true });
    expect((await importCampaignZip(out, target)).campaign.name).toBe('Zip test');
  });
});
