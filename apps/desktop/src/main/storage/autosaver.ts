import type { CampaignState, Command } from '@tabletop/core';
import type { CampaignStore } from './campaign-store';

/**
 * Continuous autosave (roadmap 1.6):
 *
 * - Every change is journaled immediately (one small line, written and
 *   flushed in the background), so a killed app loses at most the change in
 *   flight — far inside the 5 s target.
 * - The scene files are rewritten when the DM pauses (`IDLE_MS` without a
 *   change), or at the latest `MAX_MS` after the first unsaved change, and on
 *   close. Rewriting a big scene costs a little CPU in the main process, so it
 *   is kept out of the middle of painting; the DM and player windows draw in
 *   their own processes and never wait for it.
 */
export const AUTOSAVE_IDLE_MS = 2_000;
export const AUTOSAVE_MAX_MS = 20_000;

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}

export const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export type SaveStatus = { ok: true } | { ok: false; error: string };

export class Autosaver {
  readonly #store: CampaignStore;
  readonly #getState: () => CampaignState;
  readonly #timers: Timers;
  readonly #onStatus: (s: SaveStatus) => void;
  #timer: unknown = null;
  #firstUnsaved: number | null = null;
  #status: SaveStatus = { ok: true };
  #closed = false;

  constructor(
    store: CampaignStore,
    getState: () => CampaignState,
    opts: { timers?: Timers; onStatus?: (s: SaveStatus) => void } = {},
  ) {
    this.#store = store;
    this.#getState = getState;
    this.#timers = opts.timers ?? realTimers;
    this.#onStatus = opts.onStatus ?? (() => {});
  }

  get status(): SaveStatus {
    return this.#status;
  }

  /** The engine applied `command`: journal it now, save the files soon. */
  changed(command: Command): void {
    if (this.#closed) return;
    void this.#store.journal(command).then(() => this.#checkJournal());
    const now = this.#timers.now();
    this.#firstUnsaved ??= now;
    const due = Math.min(now + AUTOSAVE_IDLE_MS, this.#firstUnsaved + AUTOSAVE_MAX_MS);
    if (this.#timer !== null) this.#timers.clearTimeout(this.#timer);
    this.#timer = this.#timers.setTimeout(() => void this.save(), Math.max(0, due - now));
  }

  /** Writes the files now (e.g. before closing, exporting or switching campaigns). */
  async save(): Promise<void> {
    if (this.#timer !== null) this.#timers.clearTimeout(this.#timer);
    this.#timer = null;
    this.#firstUnsaved = null;
    try {
      await this.#store.commit(this.#getState());
      this.#setStatus(this.#store.journalError ? this.#journalStatus() : { ok: true });
    } catch (e) {
      this.#setStatus({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Saves and stops (the campaign is being closed). */
  async close(): Promise<void> {
    await this.save();
    await this.#store.idle();
    this.#closed = true;
  }

  #journalStatus(): SaveStatus {
    const e = this.#store.journalError;
    return e ? { ok: false, error: e.message } : { ok: true };
  }

  #checkJournal(): void {
    const s = this.#journalStatus();
    if (!s.ok || !this.#status.ok) this.#setStatus(s);
  }

  #setStatus(s: SaveStatus): void {
    const same =
      s.ok === this.#status.ok && (s.ok || (!this.#status.ok && s.error === this.#status.error));
    this.#status = s;
    if (!same) this.#onStatus(s);
  }
}
