import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyCommand,
  createCampaignState,
  type CampaignState,
  type Command,
} from '@tabletop/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUTOSAVE_IDLE_MS,
  AUTOSAVE_MAX_MS,
  Autosaver,
  type SaveStatus,
  type Timers,
} from './autosaver';
import { CampaignStore } from './campaign-store';

/** Manual clock: timers fire only when the test advances time. */
class FakeTimers implements Timers {
  t = 0;
  #next = 1;
  #pending = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.#next++;
    this.#pending.set(id, { at: this.t + ms, fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.#pending.delete(h as number);
  }
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
    for (const [id, p] of [...this.#pending]) {
      if (p.at <= this.t) {
        this.#pending.delete(id);
        p.fn();
      }
    }
  }
  get pending(): number {
    return this.#pending.size;
  }
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'tabletop-autosave-'));
  dirs.push(root);
  const dir = join(root, 'C');
  let state: CampaignState = createCampaignState({ id: 'c', name: 'C' });
  await CampaignStore.create(dir, state);
  const store = new CampaignStore(dir);
  await store.load();
  const timers = new FakeTimers();
  const statuses: SaveStatus[] = [];
  let commits = 0;
  const realCommit = store.commit.bind(store);
  store.commit = (s: CampaignState) => {
    commits++;
    return realCommit(s);
  };
  const saver = new Autosaver(store, () => state, { timers, onStatus: (s) => statuses.push(s) });
  const change = (cmd: Command) => {
    state = applyCommand(state, cmd).state;
    saver.changed(cmd);
  };
  return { dir, store, saver, timers, statuses, change, commits: () => commits };
}

const rename = (n: number): Command => ({ type: 'campaign.update', patch: { name: `C ${n}` } });

describe('Autosaver', () => {
  it('writes the files once the DM pauses, not on every change', async () => {
    const { saver, timers, change, commits, store } = await setup();
    for (let i = 0; i < 5; i++) {
      change(rename(i));
      timers.advance(AUTOSAVE_IDLE_MS - 100);
    }
    expect(commits()).toBe(0);
    timers.advance(100);
    expect(commits()).toBe(1);
    await store.idle();
    await saver.close();
  });

  it('writes at the latest MAX_MS after the first unsaved change, even while editing non-stop', async () => {
    const { saver, timers, change, commits, store } = await setup();
    for (let t = 0; t < AUTOSAVE_MAX_MS; t += 500) {
      change(rename(t));
      timers.advance(500);
    }
    expect(commits()).toBe(1);
    await store.idle();
    await saver.close();
  });

  it('journals every change at once, so it survives a crash before the files are written', async () => {
    const { dir, timers, change, store } = await setup();
    change(rename(1));
    change(rename(2));
    await store.drainJournal();
    expect(timers.pending).toBe(1); // the save has not run
    const reloaded = await new CampaignStore(dir).load();
    expect(reloaded.state.campaign.name).toBe('C 2');
    expect(reloaded.recovered).toBe(2);
  });

  it('reports a failed save once, and recovery once', async () => {
    const { saver, store, statuses, change } = await setup();
    const realCommit = store.commit.bind(store);
    store.commit = () => Promise.reject(new Error('disk full'));
    change(rename(1));
    await saver.save();
    await saver.save();
    expect(statuses).toEqual([{ ok: false, error: 'disk full' }]);
    store.commit = realCommit;
    await saver.save();
    expect(statuses).toEqual([{ ok: false, error: 'disk full' }, { ok: true }]);
    await saver.close();
  });

  it('close() writes everything and stops journaling', async () => {
    const { dir, saver, change, store } = await setup();
    change(rename(7));
    await saver.close();
    const reloaded = await new CampaignStore(dir).load();
    expect(reloaded.state.campaign.name).toBe('C 7');
    expect(reloaded.recovered).toBe(0);
    saver.changed(rename(8)); // ignored after close
    await store.idle();
    expect((await new CampaignStore(dir).load()).state.campaign.name).toBe('C 7');
  });
});
