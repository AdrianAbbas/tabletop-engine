import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  CampaignStateSchema,
  parseCampaignDocument,
  parseSceneDocument,
  type CampaignState,
  type Scene,
} from '@tabletop/core';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { ASSET_NAME } from '../asset-store';
import { ASSETS_DIR, CAMPAIGN_FILE, isSafeId, SCENES_DIR } from './campaign-store';

/**
 * Export / import of a campaign or a single scene as a `.zip` (roadmap 1.6).
 *
 * Campaign zip: `campaign.json`, `scenes/<id>.json`, `assets/<sha256>.<ext>`
 * (only the assets the scenes use; the hidden `.autosave` folder is never
 * included). Scene zip: `tabletop-scene.json` (marker), `scene.json` and
 * its assets. Images and videos are stored uncompressed (they already are
 * compressed); JSON is deflated.
 *
 * Import never trusts the zip: only those exact names are extracted (no
 * paths outside the target folder), every document is validated and
 * migrated, and every asset must match the hash in its name.
 */
const SCENE_MARKER = 'tabletop-scene.json';
const SCENE_FILE = 'scene.json';
/** Refuse absurd zips (the largest real campaign is a few GB of video). */
const MAX_ENTRIES = 20_000;
const MAX_TOTAL_BYTES = 64 * 1024 ** 3;

function assetsOf(scenes: Iterable<Scene>): Set<string> {
  const names = new Set<string>();
  for (const s of scenes) for (const m of s.maps) if (ASSET_NAME.test(m.asset)) names.add(m.asset);
  return names;
}

async function writeZip(
  outFile: string,
  json: { name: string; data: unknown }[],
  assets: { name: string; path: string }[],
): Promise<void> {
  const zip = new yazl.ZipFile();
  for (const j of json) zip.addBuffer(Buffer.from(JSON.stringify(j.data, null, 1)), j.name);
  for (const a of assets) zip.addFile(a.path, a.name, { compress: false });
  zip.end();
  await mkdir(dirname(outFile), { recursive: true });
  const tmp = join(dirname(outFile), `.tmp-${randomUUID()}.zip`);
  try {
    await pipeline(zip.outputStream, createWriteStream(tmp, { flush: true }));
    await rename(tmp, outFile);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

async function existingAssets(assetsDir: string, names: Set<string>) {
  const out: { name: string; path: string }[] = [];
  const missing: string[] = [];
  for (const n of [...names].sort()) {
    const path = join(assetsDir, n);
    if (await stat(path).catch(() => null)) out.push({ name: `${ASSETS_DIR}/${n}`, path });
    else missing.push(n);
  }
  return { out, missing };
}

/** Writes the whole campaign (as in `state`) to `outFile`. Returns asset names that were missing. */
export async function exportCampaignZip(
  state: CampaignState,
  campaignDir: string,
  outFile: string,
): Promise<{ missingAssets: string[] }> {
  const json = [
    { name: CAMPAIGN_FILE, data: state.campaign },
    ...state.campaign.sceneIds.map((id) => ({
      name: `${SCENES_DIR}/${id}.json`,
      data: state.scenes[id],
    })),
  ];
  const { out, missing } = await existingAssets(
    join(campaignDir, ASSETS_DIR),
    assetsOf(Object.values(state.scenes)),
  );
  await writeZip(outFile, json, out);
  return { missingAssets: missing };
}

/** Writes one scene and its maps to `outFile`. */
export async function exportSceneZip(
  scene: Scene,
  campaignDir: string,
  outFile: string,
): Promise<{ missingAssets: string[] }> {
  const { out, missing } = await existingAssets(join(campaignDir, ASSETS_DIR), assetsOf([scene]));
  await writeZip(
    outFile,
    [
      { name: SCENE_MARKER, data: { kind: 'tabletop-scene', version: 1 } },
      { name: SCENE_FILE, data: scene },
    ],
    out,
  );
  return { missingAssets: missing };
}

// ------------------------------------------------------------------ reading

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (e, z) =>
      e || !z ? reject(e ?? new Error('could not open the zip')) : resolve(z),
    ),
  );
}

function listEntries(zip: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = [];
    let total = 0;
    zip.on('entry', (e: yauzl.Entry) => {
      entries.push(e);
      total += e.uncompressedSize;
      if (entries.length > MAX_ENTRIES || total > MAX_TOTAL_BYTES) {
        reject(new Error('the zip is too large'));
        return;
      }
      zip.readEntry();
    });
    zip.on('end', () => resolve(entries));
    zip.on('error', reject);
    zip.readEntry();
  });
}

function entryStream(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) =>
    zip.openReadStream(entry, (e, s) =>
      e || !s ? reject(e ?? new Error('bad entry')) : resolve(s),
    ),
  );
}

async function readJson(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<unknown> {
  if (entry.uncompressedSize > 256 * 1024 ** 2) throw new Error(`${entry.fileName} is too large`);
  const chunks: Buffer[] = [];
  for await (const c of await entryStream(zip, entry)) chunks.push(c as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Extracts an asset, checking that its content matches the hash in its name. */
async function extractAsset(zip: yauzl.ZipFile, entry: yauzl.Entry, dir: string, name: string) {
  const target = join(dir, name);
  if (await stat(target).catch(() => null)) return; // same name = same content: already there
  const tmp = join(dir, `.tmp-${randomUUID()}`);
  const hash = createHash('sha256');
  try {
    await pipeline(
      await entryStream(zip, entry),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const c of chunks) {
          hash.update(c);
          yield c;
        }
      },
      createWriteStream(tmp, { flush: true }),
    );
    if (`${hash.digest('hex')}` !== name.slice(0, 64)) {
      throw new Error(`the map file ${name} in the zip is damaged`);
    }
    await rename(tmp, target);
  } finally {
    await rm(tmp, { force: true });
  }
}

/** Entry names, with one top-level folder stripped if the whole zip is inside one. */
function normalizedNames(entries: yauzl.Entry[], marker: string): Map<string, yauzl.Entry> {
  const files = entries.filter((e) => !e.fileName.endsWith('/'));
  let prefix = '';
  if (!files.some((e) => e.fileName === marker)) {
    const m = files.find(
      (e) => /^[^/]+\/[^/]+$/.test(e.fileName) && e.fileName.endsWith(`/${marker}`),
    );
    if (m) prefix = m.fileName.slice(0, m.fileName.length - marker.length);
  }
  const out = new Map<string, yauzl.Entry>();
  for (const e of files) {
    if (prefix && !e.fileName.startsWith(prefix)) continue;
    out.set(e.fileName.slice(prefix.length), e);
  }
  return out;
}

export async function zipKind(file: string): Promise<'campaign' | 'scene' | null> {
  const zip = await openZip(file);
  try {
    const entries = await listEntries(zip);
    if (normalizedNames(entries, CAMPAIGN_FILE).has(CAMPAIGN_FILE)) return 'campaign';
    if (normalizedNames(entries, SCENE_MARKER).has(SCENE_MARKER)) return 'scene';
    return null;
  } finally {
    zip.close();
  }
}

/**
 * Extracts a campaign zip into a new folder `targetDir` (must not exist).
 * Everything is validated first; on any problem nothing is left behind.
 */
export async function importCampaignZip(file: string, targetDir: string): Promise<CampaignState> {
  if (await stat(targetDir).catch(() => null)) throw new Error('the target folder already exists');
  const zip = await openZip(file);
  const tmpDir = join(dirname(targetDir), `.tmp-import-${randomUUID()}`);
  try {
    const names = normalizedNames(await listEntries(zip), CAMPAIGN_FILE);
    const campaignEntry = names.get(CAMPAIGN_FILE);
    if (!campaignEntry) throw new Error('this zip is not a Tabletop Engine campaign');
    const campaign = parseCampaignDocument(await readJson(zip, campaignEntry));
    const scenes: Record<string, Scene> = {};
    for (const id of campaign.sceneIds) {
      if (!isSafeId(id)) throw new Error(`the campaign has a scene id that can't be used (${id})`);
      const e = names.get(`${SCENES_DIR}/${id}.json`);
      if (!e) throw new Error(`the zip is missing scene ${id}`);
      scenes[id] = parseSceneDocument(await readJson(zip, e));
    }
    const state = CampaignStateSchema.parse({ campaign, scenes });
    await mkdir(join(tmpDir, ASSETS_DIR), { recursive: true });
    await mkdir(join(tmpDir, SCENES_DIR), { recursive: true });
    for (const name of assetsOf(Object.values(scenes))) {
      const e = names.get(`${ASSETS_DIR}/${name}`);
      if (e) await extractAsset(zip, e, join(tmpDir, ASSETS_DIR), name);
    }
    // Documents are written as validated (and migrated) here, not copied from the zip.
    await writeFile(join(tmpDir, CAMPAIGN_FILE), JSON.stringify(state.campaign, null, 1));
    for (const [id, s] of Object.entries(scenes)) {
      await writeFile(join(tmpDir, SCENES_DIR, `${id}.json`), JSON.stringify(s));
    }
    await rename(tmpDir, targetDir);
    return state;
  } catch (e) {
    await rm(tmpDir, { recursive: true, force: true });
    throw e;
  } finally {
    zip.close();
  }
}

/**
 * Reads a scene zip: validates the scene and copies its maps into
 * `assetsDir` (the open campaign's). Returns the scene as stored in the zip;
 * the caller gives it a new id.
 */
export async function importSceneZip(file: string, assetsDir: string): Promise<Scene> {
  const zip = await openZip(file);
  try {
    const names = normalizedNames(await listEntries(zip), SCENE_MARKER);
    const sceneEntry = names.get(SCENE_FILE);
    if (!names.has(SCENE_MARKER) || !sceneEntry) {
      throw new Error('this zip is not a Tabletop Engine scene');
    }
    const scene = parseSceneDocument(await readJson(zip, sceneEntry));
    await mkdir(assetsDir, { recursive: true });
    for (const name of assetsOf([scene])) {
      const e = names.get(`${ASSETS_DIR}/${name}`);
      if (e) await extractAsset(zip, e, assetsDir, name);
    }
    return scene;
  } finally {
    zip.close();
  }
}
