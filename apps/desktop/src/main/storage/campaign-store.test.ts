import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyCommand,
  createCampaignState,
  createScene,
  type CampaignState,
  type Command,
} from '@tabletop/core';
import { afterEach, describe, expect, it } from 'vitest';
import { CampaignStore } from './campaign-store';
import { nodeDisk, type Disk } from './disk';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tabletop-campaign-'));
  dirs.push(d);
  return join(d, 'My campaign');
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function startState(): CampaignState {
  const s = createCampaignState({ id: 'c1', name: 'Lost Mine' });
  const a = createScene({ id: 'scene-a', name: 'Cave' });
  return {
    campaign: { ...s.campaign, sceneIds: ['scene-a'], activeSceneId: 'scene-a' },
    scenes: { 'scene-a': a },
  };
}

/** A few realistic edits: rename, new scene, fog, folder. */
function edits(n: number): Command[] {
  const list: Command[] = [];
  for (let i = 0; i < n; i++) {
    const k = i % 4;
    if (k === 0)
      list.push({ type: 'scene.update', sceneId: 'scene-a', patch: { name: `Cave ${i}` } });
    if (k === 1)
      list.push({ type: 'scene.create', scene: createScene({ id: `s${i}`, name: `Scene ${i}` }) });
    if (k === 2) {
      list.push({
        type: 'fog.addOperation',
        sceneId: 'scene-a',
        operation: {
          id: `f${i}`,
          mode: 'reveal',
          shape: { kind: 'circle', centerMm: { x: i, y: i }, radiusMm: 10 },
        },
      });
    }
    if (k === 3)
      list.push({ type: 'folder.create', folder: { id: `folder${i}`, name: `Act ${i}` } });
  }
  return list;
}

function applyAll(state: CampaignState, cmds: Command[]): CampaignState {
  let s = state;
  for (const c of cmds) s = applyCommand(s, c).state;
  return s;
}

/**
 * A disk where the power goes out at operation number `failAt` (counted from
 * when it's armed): that operation is torn (half a file / half a line is
 * written), and every operation after it fails too.
 */
class PowerCutDisk implements Disk {
  ops = 0;
  armed = false;
  dead = false;
  constructor(public failAt: number) {}
  #step(): boolean {
    if (this.dead) throw new Error('no power');
    if (!this.armed) return false;
    if (this.ops++ === this.failAt) {
      this.dead = true;
      return true;
    }
    return false;
  }
  readFile = (p: string) =>
    this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.readFile(p);
  async writeFileSynced(p: string, data: string | Uint8Array) {
    if (this.#step()) {
      const half = typeof data === 'string' ? data.slice(0, data.length >> 1) : data;
      writeFileSync(p, half);
      throw new Error('power cut while writing');
    }
    return nodeDisk.writeFileSynced(p, data);
  }
  rename = (a: string, b: string) =>
    this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.rename(a, b);
  remove = (p: string) => (this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.remove(p));
  mkdir = (p: string) => (this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.mkdir(p));
  readdir = (p: string) => (this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.readdir(p));
  exists = (p: string) => (this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.exists(p));
  syncDir = (p: string) => (this.#step() ? Promise.reject(new Error('cut')) : nodeDisk.syncDir(p));
  async appendSynced(p: string, data: string) {
    if (this.#step()) {
      appendFileSync(p, data.slice(0, data.length >> 1));
      throw new Error('power cut while appending');
    }
    return nodeDisk.appendSynced(p, data);
  }
}

describe('CampaignStore: folder layout and saving', () => {
  it('creates campaign.json, scenes/<id>.json, assets/ and .autosave/', async () => {
    const dir = tempDir();
    await CampaignStore.create(dir, startState());
    expect(readdirSync(dir).sort()).toEqual(['.autosave', 'assets', 'campaign.json', 'scenes']);
    expect(readdirSync(join(dir, 'scenes'))).toEqual(['scene-a.json']);
    const campaign = JSON.parse(readFileSync(join(dir, 'campaign.json'), 'utf8'));
    expect(campaign).toMatchObject({ name: 'Lost Mine', sceneIds: ['scene-a'], schemaVersion: 2 });
    await expect(CampaignStore.create(dir, startState())).rejects.toThrow(/already a campaign/);
  });

  it('a save writes only what changed and removes deleted scenes', async () => {
    const dir = tempDir();
    const store = await CampaignStore.create(dir, startState());
    let s = applyAll(startState(), edits(2)); // rename scene-a, add s1
    await store.commit(s);
    expect(readdirSync(join(dir, 'scenes')).sort()).toEqual(['s1.json', 'scene-a.json']);
    s = applyCommand(s, { type: 'scene.delete', sceneId: 's1' }).state;
    expect(store.hasChanges(s)).toBe(true);
    await store.commit(s);
    expect(store.hasChanges(s)).toBe(false);
    expect(readdirSync(join(dir, 'scenes'))).toEqual(['scene-a.json']);
    const loaded = await new CampaignStore(dir).load();
    expect(loaded.state).toEqual(s);
    expect(loaded.recovered).toBe(0);
  });

  it('refuses scene ids that are not safe file names', async () => {
    const s = startState();
    const bad = createScene({ id: '../evil', name: 'X' });
    s.scenes['../evil'] = bad;
    s.campaign.sceneIds.push('../evil');
    await expect(CampaignStore.create(tempDir(), s)).rejects.toThrow(/file name/);
  });
});

describe('CampaignStore: crash recovery (the app is killed mid-edit)', () => {
  it('every journaled change is recovered after a kill, without any save', async () => {
    const dir = tempDir();
    const store = await CampaignStore.create(dir, startState());
    const cmds = edits(12);
    for (const c of cmds) await store.journal(c);
    // Killed here: no save ran. Relaunch:
    const loaded = await new CampaignStore(dir).load();
    expect(loaded.recovered).toBe(12);
    expect(loaded.state).toEqual(applyAll(startState(), cmds));
  });

  it('changes made during a save are not lost (they go to the next journal)', async () => {
    const dir = tempDir();
    const store = await CampaignStore.create(dir, startState());
    const cmds = edits(8);
    let s = startState();
    for (const c of cmds.slice(0, 4)) {
      s = applyCommand(s, c).state;
      void store.journal(c);
    }
    const saving = store.commit(s);
    for (const c of cmds.slice(4)) {
      s = applyCommand(s, c).state;
      void store.journal(c);
    }
    await saving;
    await store.drainJournal();
    const loaded = await new CampaignStore(dir).load();
    expect(loaded.recovered).toBe(4);
    expect(loaded.state).toEqual(s);
  });

  it('a change cut off half-way is dropped; everything before it is recovered', async () => {
    const dir = tempDir();
    const store = await CampaignStore.create(dir, startState());
    const cmds = edits(5);
    for (const c of cmds) await store.journal(c);
    const journal = readdirSync(join(dir, '.autosave')).find((f) => f.startsWith('journal-'))!;
    appendFileSync(join(dir, '.autosave', journal), '{"n":6,"c":{"type":"scene.upd');
    const loaded = await new CampaignStore(dir).load();
    expect(loaded.recovered).toBe(5);
    expect(loaded.state).toEqual(applyAll(startState(), cmds));
    expect(loaded.warnings.join(' ')).toMatch(/could not be recovered/);
  });

  it('opening a campaign copied without .autosave uses its files as they are', async () => {
    const dir = tempDir();
    const store = await CampaignStore.create(dir, startState());
    const s = applyAll(startState(), edits(3));
    await store.commit(s);
    rmSync(join(dir, '.autosave'), { recursive: true });
    const loaded = await new CampaignStore(dir).load();
    expect(loaded.state).toEqual(s);
  });
});

describe('CampaignStore: the power cuts out during a save', () => {
  it('at every single disk operation of a save, the campaign reopens intact with no change lost', async () => {
    const before = edits(6);
    const during = edits(10).slice(6);
    let completedAt: number | null = null;
    for (let failAt = 0; completedAt === null; failAt++) {
      expect(failAt, 'the save never finished').toBeLessThan(200);
      const dir = tempDir();
      const disk = new PowerCutDisk(failAt);
      const store = await CampaignStore.create(dir, startState(), disk);
      let s = startState();
      for (const c of before) {
        s = applyCommand(s, c).state;
        await store.journal(c);
      }
      disk.armed = true;
      const saving = store.commit(s).then(
        () => true,
        () => false,
      );
      // The DM keeps editing while it saves; these are journaled (until the power goes).
      const journaled: Command[] = [];
      for (const c of during) {
        await store.journal(c);
        if (store.journalError) break; // this change didn't make it to disk
        journaled.push(c);
      }
      const saved = await saving;
      await store.drainJournal();
      if (saved && !disk.dead) completedAt = failAt;

      // Power back on: open with a healthy disk.
      const loaded = await new CampaignStore(dir).load();
      const expected = applyAll(s, journaled);
      expect(loaded.state, `power cut at operation ${failAt}`).toEqual(expected);
      // And it saves and reopens normally afterwards.
      const again = new CampaignStore(dir);
      const l2 = await again.load();
      await again.commit(l2.state);
      expect((await new CampaignStore(dir).load()).state).toEqual(expected);
    }
    // Sanity: the save really has many steps, each one was tried.
    expect(completedAt).toBeGreaterThan(8);
  });
});

describe('autosave cost', () => {
  it('never blocks the main process for long while saving a big scene', async () => {
    const dir = tempDir();
    let state = startState();
    await CampaignStore.create(dir, state);
    const store = new CampaignStore(dir);
    await store.load();
    // A long session: 5000 fog strokes of 40 points each (~5 MB of JSON).
    for (let i = 0; i < 5000; i++) {
      const cmd: Command = {
        type: 'fog.addOperation',
        sceneId: 'scene-a',
        operation: {
          id: `stroke-${i}`,
          mode: 'reveal',
          shape: {
            kind: 'stroke',
            radiusMm: 20,
            pointsMm: Array.from({ length: 40 }, (_, k) => ({ x: i + k, y: k })),
          },
        },
      };
      state = applyCommand(state, cmd).state;
    }
    // Measure the longest gap between event-loop turns during the save.
    let last = performance.now();
    let worst = 0;
    const tick = setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }, 1);
    await store.commit(state);
    await store.idle();
    clearInterval(tick);
    // The DM and player windows draw in their own processes; this bounds how
    // long IPC to them can wait. Generous for slow CI machines.
    expect(worst).toBeLessThan(150);
    expect((await new CampaignStore(dir).load()).state).toEqual(state);
  });
});
