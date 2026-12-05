import { join } from 'node:path';
import {
  applyCommand,
  CampaignStateSchema,
  CommandSchema,
  parseCampaignDocument,
  parseSceneDocument,
  SCHEMA_VERSION,
  type CampaignState,
  type Command,
  type Scene,
} from '@tabletop/core';
import { nodeDisk, writeAtomic, type Disk } from './disk';

/**
 * A campaign on disk (roadmap 1.6, ADR-0008):
 *
 * ```
 * <campaign folder>/
 *   campaign.json            campaign metadata, scene order, scene folders
 *   scenes/<id>.json         one file per scene
 *   assets/<sha256>.<ext>    imported maps (copied in, see campaign-assets.ts)
 *   .autosave/               crash-recovery journal (hidden; never exported)
 *     state.json             { revision }: which journals the files above already contain
 *     journal-<n>.jsonl      every change since, one command per line
 *     pending-<n>/           a save in progress (see below)
 * ```
 *
 * **Every change is journaled at once** (`journal`: one small line, appended
 * and flushed in the background), so a crash or a killed process loses at
 * most the change being made at that instant. The scene files themselves are
 * rewritten only now and then (`commit`, called by the autosaver when the DM
 * pauses), which keeps saving cheap while the DM is busy.
 *
 * **A save can never leave a broken campaign**, even if the power cuts out
 * half-way: the new files are first written to `.autosave/pending-<n>/` and
 * flushed, then a `COMMIT.json` list is written (atomically) — that is the
 * moment the save "happens". Only then are the files moved into place. When
 * a campaign is opened, a pending save with a COMMIT is finished (moving files
 * is safe to repeat) and one without it is thrown away; the journals then
 * replay whatever happened after the last save.
 *
 * No Electron imports, so it is unit-tested with failures injected at every step.
 */
export const CAMPAIGN_FILE = 'campaign.json';
export const SCENES_DIR = 'scenes';
export const ASSETS_DIR = 'assets';
export const AUTOSAVE_DIR = '.autosave';
const STATE_FILE = 'state.json';
const COMMIT_FILE = 'COMMIT.json';

/** Scene ids become file names: only plain ids are allowed (the app makes UUIDs). */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function sceneFile(id: string): string {
  if (!SAFE_ID.test(id)) throw new Error(`scene id "${id}" can't be used as a file name`);
  return `${SCENES_DIR}/${id}.json`;
}

export function isSafeId(id: string): boolean {
  return SAFE_ID.test(id);
}

export interface LoadResult {
  state: CampaignState;
  /** Changes replayed from the journal (work recovered after a crash). */
  recovered: number;
  /** Problems found and repaired while opening (shown to the DM). */
  warnings: string[];
}

interface CommitManifest {
  revision: number;
  /** Files in the pending folder → where they go (relative to the campaign folder). */
  write: { from: string; to: string }[];
  delete: string[];
}

type JournalLine = { n: number; c: Command };

export class CampaignStore {
  readonly dir: string;
  readonly #disk: Disk;
  /** Journals numbered ≥ this are not in the files yet. */
  #revision = 0;
  /** The journal new changes go to. */
  #journal = 1;
  #seq = 0;
  /** What the files on disk hold (null = everything must be written). */
  #saved: CampaignState | null = null;
  /** Lines waiting to be appended, per journal number. */
  #pendingLines: { journal: number; text: string }[] = [];
  #flushing: Promise<void> | null = null;
  #commits: Promise<unknown> = Promise.resolve();
  #journalError: Error | null = null;

  constructor(dir: string, disk: Disk = nodeDisk) {
    this.dir = dir;
    this.#disk = disk;
  }

  #path(rel: string): string {
    return join(this.dir, ...rel.split('/'));
  }

  /** The folder holds a campaign (has a campaign.json). */
  static async isCampaign(dir: string, disk: Disk = nodeDisk): Promise<boolean> {
    return disk.exists(join(dir, CAMPAIGN_FILE));
  }

  /** Writes a brand-new campaign into an empty (or new) folder. */
  static async create(
    dir: string,
    state: CampaignState,
    disk: Disk = nodeDisk,
  ): Promise<CampaignStore> {
    CampaignStateSchema.parse(state);
    if (await CampaignStore.isCampaign(dir, disk)) {
      throw new Error('there is already a campaign in this folder');
    }
    await disk.mkdir(join(dir, ASSETS_DIR));
    await disk.mkdir(join(dir, SCENES_DIR));
    await disk.mkdir(join(dir, AUTOSAVE_DIR));
    const store = new CampaignStore(dir, disk);
    await store.commit(state);
    return store;
  }

  /**
   * Opens the campaign: finishes or discards an interrupted save, reads the
   * files and replays the journal (crash recovery).
   */
  async load(): Promise<LoadResult> {
    const disk = this.#disk;
    const warnings: string[] = [];
    await disk.mkdir(this.#path(AUTOSAVE_DIR));
    await disk.mkdir(this.#path(ASSETS_DIR));
    await disk.mkdir(this.#path(SCENES_DIR));
    await this.#finishInterruptedSaves();
    await this.#removeTempFiles();

    this.#revision = await this.#readRevision();
    const campaign = parseCampaignDocument(
      JSON.parse(await disk.readFile(this.#path(CAMPAIGN_FILE))),
    );
    let migrated =
      (JSON.parse(await disk.readFile(this.#path(CAMPAIGN_FILE))) as { schemaVersion?: number })
        .schemaVersion !== SCHEMA_VERSION;
    const scenes: Record<string, Scene> = {};
    const sceneIds: string[] = [];
    for (const id of campaign.sceneIds) {
      let raw: unknown;
      try {
        raw = JSON.parse(await disk.readFile(this.#path(sceneFile(id))));
      } catch {
        warnings.push(`A scene file was missing or unreadable and was left out (${id}).`);
        continue;
      }
      const scene = parseSceneDocument(raw);
      if ((raw as { schemaVersion?: number }).schemaVersion !== SCHEMA_VERSION) migrated = true;
      if (scene.id !== id) throw new Error(`scenes/${id}.json holds scene "${scene.id}"`);
      const folderOk =
        scene.folderId === null || campaign.folders.some((f) => f.id === scene.folderId);
      scenes[id] = folderOk ? scene : { ...scene, folderId: null };
      sceneIds.push(id);
    }
    const active =
      campaign.activeSceneId !== null && sceneIds.includes(campaign.activeSceneId)
        ? campaign.activeSceneId
        : null;
    let state: CampaignState = CampaignStateSchema.parse({
      campaign: { ...campaign, sceneIds, activeSceneId: active },
      scenes,
    });
    const filesState = state;
    const repaired = sceneIds.length !== campaign.sceneIds.length;

    // Replay the journals written since the last save, oldest first.
    let recovered = 0;
    const journals = (await disk.readdir(this.#path(AUTOSAVE_DIR)))
      .map((f) => /^journal-(\d+)\.jsonl$/.exec(f))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
    let stop = false;
    for (const n of journals) {
      const file = this.#path(`${AUTOSAVE_DIR}/journal-${n}.jsonl`);
      if (n < this.#revision || stop) {
        await disk.remove(file);
        continue;
      }
      const text = await disk.readFile(file);
      for (const line of text.split('\n')) {
        if (line.trim() === '') continue;
        let cmd: Command;
        try {
          const parsed = JSON.parse(line) as JournalLine;
          cmd = CommandSchema.parse(parsed.c);
          state = applyCommand(state, cmd).state;
        } catch {
          // A line cut off by a crash (or a change that no longer fits): stop here.
          warnings.push('The last change before the crash could not be recovered.');
          stop = true;
          break;
        }
        recovered++;
      }
    }
    // Everything recovered goes into the next save; journals stay until then.
    this.#journal = Math.max(this.#revision, journals.at(-1) ?? 0, 1);
    this.#saved = migrated || repaired ? null : filesState;
    if (stop) {
      // Don't append after a damaged line: start a fresh journal.
      this.#journal++;
    }
    return { state, recovered, warnings };
  }

  async #readRevision(): Promise<number> {
    try {
      const s = JSON.parse(
        await this.#disk.readFile(this.#path(`${AUTOSAVE_DIR}/${STATE_FILE}`)),
      ) as {
        revision?: unknown;
      };
      return typeof s.revision === 'number' && Number.isInteger(s.revision) ? s.revision : 0;
    } catch {
      // No .autosave (e.g. a copied or imported campaign): the files are all there is.
      return Number.MAX_SAFE_INTEGER;
    }
  }

  async #finishInterruptedSaves(): Promise<void> {
    const disk = this.#disk;
    const entries = (await disk.readdir(this.#path(AUTOSAVE_DIR)))
      .map((f) => /^pending-(\d+)$/.exec(f))
      .filter((m): m is RegExpExecArray => m !== null)
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    for (const m of entries) {
      const dir = this.#path(`${AUTOSAVE_DIR}/${m[0]}`);
      let manifest: CommitManifest | null;
      try {
        manifest = JSON.parse(await disk.readFile(join(dir, COMMIT_FILE))) as CommitManifest;
      } catch {
        manifest = null;
      }
      if (manifest) await this.#apply(dir, manifest);
      else await disk.remove(dir);
    }
  }

  async #removeTempFiles(): Promise<void> {
    for (const rel of ['', SCENES_DIR, AUTOSAVE_DIR]) {
      const dir = rel ? this.#path(rel) : this.dir;
      for (const f of await this.#disk.readdir(dir)) {
        if (f.startsWith('.tmp-')) await this.#disk.remove(join(dir, f));
      }
    }
  }

  /** Moves a committed save's files into place. Safe to repeat after a crash. */
  async #apply(pendingDir: string, manifest: CommitManifest): Promise<void> {
    const disk = this.#disk;
    for (const w of manifest.write) {
      const from = join(pendingDir, w.from);
      // Already moved by an earlier, interrupted attempt?
      if (await disk.exists(from)) await disk.rename(from, this.#path(w.to));
    }
    for (const d of manifest.delete) await disk.remove(this.#path(d));
    await disk.syncDir(this.#path(SCENES_DIR));
    await disk.syncDir(this.#path(AUTOSAVE_DIR));
    await disk.syncDir(this.dir);
    await disk.remove(pendingDir);
  }

  // ------------------------------------------------------------- journal

  /**
   * Records a change (in the background; returns when it is on disk). Call it
   * with every command the engine applied, in order.
   */
  journal(command: Command): Promise<void> {
    this.#seq++;
    this.#pendingLines.push({
      journal: this.#journal,
      text: JSON.stringify({ n: this.#seq, c: command } satisfies JournalLine) + '\n',
    });
    return this.#flushJournal();
  }

  /** The last journal problem (e.g. the disk is full), if any. */
  get journalError(): Error | null {
    return this.#journalError;
  }

  #flushJournal(): Promise<void> {
    if (this.#flushing) return this.#flushing.then(() => this.#flushJournal());
    if (this.#pendingLines.length === 0) return Promise.resolve();
    const run = (async () => {
      while (this.#pendingLines.length > 0) {
        // One write per journal file for everything queued meanwhile.
        const journal = this.#pendingLines[0]!.journal;
        let text = '';
        while (this.#pendingLines[0]?.journal === journal) text += this.#pendingLines.shift()!.text;
        try {
          await this.#disk.appendSynced(
            this.#path(`${AUTOSAVE_DIR}/journal-${journal}.jsonl`),
            text,
          );
          this.#journalError = null;
        } catch (e) {
          this.#journalError = e instanceof Error ? e : new Error(String(e));
        }
      }
    })();
    this.#flushing = run.finally(() => {
      this.#flushing = null;
    });
    return this.#flushing;
  }

  /** Waits until every journaled change is on disk. */
  async drainJournal(): Promise<void> {
    while (this.#flushing || this.#pendingLines.length > 0) await this.#flushJournal();
  }

  // ------------------------------------------------------------- saving

  /** True when `state` differs from what the files hold. */
  hasChanges(state: CampaignState): boolean {
    const saved = this.#saved;
    if (!saved) return true;
    if (saved.campaign !== state.campaign) return true;
    const ids = Object.keys(state.scenes);
    if (ids.length !== Object.keys(saved.scenes).length) return true;
    return ids.some((id) => saved.scenes[id] !== state.scenes[id]);
  }

  /**
   * Writes `state` into the campaign files (only what changed since the last
   * save), safely (see the class comment). Saves run one at a time.
   */
  commit(state: CampaignState): Promise<void> {
    // From now on new changes go to the next journal: they are not in this save. (Switched right
    // away, not when the save starts: a change journaled meanwhile must not land in a journal
    // this save deletes.)
    const revision = this.#journal + 1;
    this.#journal = revision;
    const run = this.#commits.then(() => this.#commit(state, revision));
    this.#commits = run.catch(() => {});
    return run;
  }

  async #commit(state: CampaignState, revision: number): Promise<void> {
    if (!this.hasChanges(state)) return;
    const disk = this.#disk;

    const saved = this.#saved;
    const docs: { to: string; data: string }[] = [];
    if (!saved || saved.campaign !== state.campaign) {
      docs.push({ to: CAMPAIGN_FILE, data: JSON.stringify(state.campaign, null, 1) });
    }
    for (const [id, scene] of Object.entries(state.scenes)) {
      if (!saved || saved.scenes[id] !== scene) {
        docs.push({ to: sceneFile(id), data: JSON.stringify(scene) });
      }
    }
    const deleted = saved
      ? Object.keys(saved.scenes)
          .filter((id) => !state.scenes[id])
          .map((id) => sceneFile(id))
      : [];
    docs.push({ to: `${AUTOSAVE_DIR}/${STATE_FILE}`, data: JSON.stringify({ revision }) });

    const pending = this.#path(`${AUTOSAVE_DIR}/pending-${revision}`);
    await disk.remove(pending);
    await disk.mkdir(pending);
    const manifest: CommitManifest = { revision, write: [], delete: deleted };
    for (const [i, d] of docs.entries()) {
      const from = `${i}.json`;
      await disk.writeFileSynced(join(pending, from), d.data);
      manifest.write.push({ from, to: d.to });
    }
    await disk.syncDir(pending);
    await writeAtomic(disk, join(pending, COMMIT_FILE), JSON.stringify(manifest));
    // ↑ The save has happened. Below only moves files (repeated on the next open if interrupted).
    await this.#apply(pending, manifest);
    this.#revision = revision;
    this.#saved = state;
    // Journals before this save are now in the files.
    await this.drainJournal();
    for (const f of await disk.readdir(this.#path(AUTOSAVE_DIR))) {
      const m = /^journal-(\d+)\.jsonl$/.exec(f);
      if (m && Number(m[1]) < revision) await disk.remove(this.#path(`${AUTOSAVE_DIR}/${f}`));
    }
  }

  /** Waits for the journal and any save in progress. */
  async idle(): Promise<void> {
    await this.drainJournal();
    await this.#commits;
  }
}
