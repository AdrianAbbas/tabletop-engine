import { mkdirSync, readFileSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createCampaignState, createScene, type CampaignState, type Scene } from '@tabletop/core';
import { z } from 'zod';
import type { CampaignInfo } from '../../shared/api';
import type { AssetStore } from '../asset-store';
import type { Engine } from '../engine';
import { Autosaver, type SaveStatus, type Timers } from './autosaver';
import { ASSETS_DIR, CampaignStore } from './campaign-store';
import {
  exportCampaignZip,
  exportSceneZip,
  importCampaignZip,
  importSceneZip,
} from './campaign-zip';
import { nodeDisk, writeAtomic } from './disk';

/**
 * Which campaign is open (roadmap 1.6): creates, opens and closes campaigns,
 * keeps the recent-campaigns list (`campaigns.json` in app-data, it belongs
 * to this computer) and reopens the last campaign on launch. Wires the
 * engine to the campaign's autosave. No Electron imports.
 */
const RecentsSchema = z.object({
  version: z.literal(1),
  recent: z.array(z.object({ dir: z.string(), name: z.string() })),
});
type Recents = z.infer<typeof RecentsSchema>;
const MAX_RECENT = 10;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A folder name made from a campaign name that is valid on Windows (and everywhere else). */
export function folderNameFor(name: string): string {
  let n = name
    .replace(/[<>:"/\\|?*]/g, '')
    // eslint-disable-next-line no-control-regex -- control characters are invalid in file names
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 100)
    .trim();
  if (n === '' || n.startsWith('.')) n = `Campaign${n}`;
  if (WINDOWS_RESERVED.test(n)) n = `${n} campaign`;
  return n;
}

/** `parent/<name>`, or `<name> (2)`, `(3)`… if that exists already. */
export async function uniqueFolder(parent: string, name: string): Promise<string> {
  const base = folderNameFor(name);
  const taken = new Set((await readdir(parent).catch(() => [])).map((f) => f.toLowerCase()));
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? base : `${base} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return join(parent, candidate);
  }
}

/** A new campaign: one empty scene, ready for a map. */
export function newCampaignState(name: string): CampaignState {
  const s = createCampaignState({ id: crypto.randomUUID(), name });
  const scene = createScene({ id: crypto.randomUUID(), name: 'Scene 1' });
  return {
    campaign: { ...s.campaign, sceneIds: [scene.id], activeSceneId: scene.id },
    scenes: { [scene.id]: scene },
  };
}

interface Open {
  dir: string;
  store: CampaignStore;
  autosaver: Autosaver;
  offApplied: () => void;
}

export interface CampaignManagerDeps {
  engine: Engine;
  assets: AssetStore;
  /** `campaigns.json` (recent list). */
  recentsFile: string;
  /** Where new and imported campaigns go: Documents → Tabletop Engine → Campaigns. */
  campaignsRoot: string;
  onInfo(info: CampaignInfo): void;
  timers?: Timers;
}

export class CampaignManager {
  readonly #deps: CampaignManagerDeps;
  #open: Open | null = null;
  #recents: Recents;
  #recovered = 0;
  #warnings: string[] = [];
  #save: SaveStatus = { ok: true };
  #lastName = '';
  /** Campaign operations run one at a time. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: CampaignManagerDeps) {
    this.#deps = deps;
    this.#recents = this.#readRecents();
  }

  get dir(): string | null {
    return this.#open?.dir ?? null;
  }

  get campaignsRoot(): string {
    return this.#deps.campaignsRoot;
  }

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn);
    this.#queue = run.catch(() => {});
    return run;
  }

  info(): CampaignInfo {
    const state = this.#deps.engine.state;
    return {
      open: this.#open ? { name: state.campaign.name, dir: this.#open.dir } : null,
      recent: this.#recents.recent.map((r) => ({ ...r })),
      recovered: this.#recovered,
      warnings: [...this.#warnings],
      save: this.#save,
      campaignsRoot: this.#deps.campaignsRoot,
    };
  }

  #emit(): void {
    this.#deps.onInfo(this.info());
  }

  /** On launch: reopen the last campaign, or make a first one. */
  start(): Promise<CampaignInfo> {
    return this.#serial(async () => {
      for (const r of this.#recents.recent) {
        if (await CampaignStore.isCampaign(r.dir)) {
          try {
            await this.#openDir(r.dir);
            return this.info();
          } catch (e) {
            this.#warnings = [`The last campaign could not be opened: ${errorText(e)}`];
          }
          break;
        }
      }
      const warnings = this.#warnings;
      await this.#create('My campaign', null);
      this.#warnings = warnings;
      this.#emit();
      return this.info();
    });
  }

  create(name: string, parentDir: string | null): Promise<CampaignInfo> {
    return this.#serial(async () => {
      await this.#create(name, parentDir);
      return this.info();
    });
  }

  async #create(name: string, parentDir: string | null): Promise<void> {
    const parent = parentDir ?? this.#deps.campaignsRoot;
    await mkdir(parent, { recursive: true });
    const dir = await uniqueFolder(parent, name);
    await CampaignStore.create(dir, newCampaignState(name.trim() || 'My campaign'));
    await this.#openDir(dir);
  }

  open(dir: string): Promise<CampaignInfo> {
    return this.#serial(async () => {
      if (!(await CampaignStore.isCampaign(dir))) {
        throw new Error('That folder is not a campaign (it has no campaign.json).');
      }
      await this.#openDir(dir);
      return this.info();
    });
  }

  async #openDir(dir: string): Promise<void> {
    dir = resolve(dir);
    await this.#close();
    const store = new CampaignStore(dir);
    const loaded = await store.load();
    const { engine, assets } = this.#deps;
    assets.setCampaignAssetsDir(join(dir, ASSETS_DIR));
    engine.load(loaded.state);
    const autosaver = new Autosaver(store, () => engine.state, {
      ...(this.#deps.timers ? { timers: this.#deps.timers } : {}),
      onStatus: (s) => {
        this.#save = s;
        this.#emit();
      },
    });
    const offApplied = engine.onApplied((cmd) => {
      autosaver.changed(cmd);
      const name = engine.state.campaign.name;
      if (name !== this.#lastName) {
        this.#lastName = name;
        void this.#remember(dir, name).then(() => this.#emit());
      }
    });
    this.#open = { dir, store, autosaver, offApplied };
    this.#recovered = loaded.recovered;
    this.#warnings = loaded.warnings;
    this.#save = { ok: true };
    this.#lastName = loaded.state.campaign.name;
    // Recovered work (or repaired files) goes into the files right away.
    if (loaded.recovered > 0 || store.hasChanges(loaded.state)) await autosaver.save();
    await this.#remember(dir, loaded.state.campaign.name);
    this.#emit();
  }

  /** Saves and closes the open campaign (before quitting). */
  close(): Promise<void> {
    return this.#serial(() => this.#close());
  }

  async #close(): Promise<void> {
    const o = this.#open;
    if (!o) return;
    o.offApplied();
    await o.autosaver.close();
    this.#open = null;
    this.#deps.assets.setCampaignAssetsDir(null);
  }

  /** Saves the files now (e.g. before exporting). */
  async flush(): Promise<void> {
    await this.#open?.autosaver.save();
    await this.#open?.store.idle();
  }

  dismissRecovery(): CampaignInfo {
    this.#recovered = 0;
    this.#warnings = [];
    this.#emit();
    return this.info();
  }

  isRecent(dir: string): boolean {
    return this.#recents.recent.some((r) => r.dir === dir);
  }

  // ----------------------------------------------------------- zip

  async exportCampaign(outFile: string): Promise<{ missingAssets: string[] }> {
    const o = this.#open;
    if (!o) throw new Error('no campaign is open');
    await this.flush();
    return exportCampaignZip(this.#deps.engine.state, o.dir, outFile);
  }

  async exportScene(sceneId: string, outFile: string): Promise<{ missingAssets: string[] }> {
    const o = this.#open;
    const scene = this.#deps.engine.state.scenes[sceneId];
    if (!o || !scene) throw new Error('no such scene');
    return exportSceneZip(scene, o.dir, outFile);
  }

  /** Imports a campaign zip as a new campaign folder and opens it. */
  importCampaign(zipFile: string): Promise<CampaignInfo> {
    return this.#serial(async () => {
      const root = this.#deps.campaignsRoot;
      await mkdir(root, { recursive: true });
      // Peek at the name for the folder; the import validates everything again.
      const tmpTarget = await uniqueFolder(root, 'Imported campaign');
      const state = await importCampaignZip(zipFile, tmpTarget);
      let dir = tmpTarget;
      const wanted = await uniqueFolder(root, state.campaign.name);
      if (wanted !== tmpTarget) {
        try {
          await nodeDisk.rename(tmpTarget, wanted);
          dir = wanted;
        } catch {
          // Keep the "Imported campaign" folder name.
        }
      }
      await this.#openDir(dir);
      return this.info();
    });
  }

  /**
   * Reads a scene zip into the open campaign (maps copied into its assets).
   * Returns the scene with a fresh id, outside any folder, for the engine to add.
   */
  async readSceneZip(zipFile: string): Promise<Scene> {
    const o = this.#open;
    if (!o) throw new Error('no campaign is open');
    const scene = await importSceneZip(zipFile, join(o.dir, ASSETS_DIR));
    return { ...scene, id: crypto.randomUUID(), folderId: null };
  }

  // ----------------------------------------------------------- recents

  #readRecents(): Recents {
    try {
      return RecentsSchema.parse(JSON.parse(readFileSync(this.#deps.recentsFile, 'utf8')));
    } catch {
      return { version: 1, recent: [] };
    }
  }

  async #remember(dir: string, name: string): Promise<void> {
    const recent = [{ dir, name }, ...this.#recents.recent.filter((r) => r.dir !== dir)].slice(
      0,
      MAX_RECENT,
    );
    this.#recents = { version: 1, recent };
    try {
      mkdirSync(dirname(this.#deps.recentsFile), { recursive: true });
      await writeAtomic(nodeDisk, this.#deps.recentsFile, JSON.stringify(this.#recents, null, 2));
    } catch (e) {
      console.error('could not save the recent campaigns list', e);
    }
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
