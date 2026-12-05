import type { CampaignState } from '../schema/campaign';
import { applyCommand } from './apply';
import type { Command } from './schema';

interface Entry {
  command: Command;
  inverse: Command;
}

export interface HistoryOptions {
  /** Maximum number of undo steps kept (oldest are dropped). Default 500. */
  limit?: number;
  /**
   * Called with every command that changed the state: the command itself for
   * execute/redo, its inverse for undo. Replaying these in order on the
   * starting state gives the current state (the autosave journal, step 1.6).
   */
  onApply?: (applied: Command) => void;
}

/**
 * Holds the current campaign state plus undo/redo stacks. Executing a new
 * command clears the redo stack. A command that throws leaves everything
 * unchanged.
 */
export class History {
  #state: CampaignState;
  #undo: Entry[] = [];
  #redo: Entry[] = [];
  readonly #limit: number;
  readonly #onApply: ((applied: Command) => void) | undefined;

  constructor(initial: CampaignState, options: HistoryOptions = {}) {
    this.#state = initial;
    this.#limit = Math.max(1, options.limit ?? 500);
    this.#onApply = options.onApply;
  }

  get state(): CampaignState {
    return this.#state;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  get undoDepth(): number {
    return this.#undo.length;
  }

  get redoDepth(): number {
    return this.#redo.length;
  }

  execute(command: Command): CampaignState {
    const { state, inverse } = applyCommand(this.#state, command);
    this.#state = state;
    this.#undo.push({ command, inverse });
    if (this.#undo.length > this.#limit) this.#undo.shift();
    this.#redo = [];
    this.#onApply?.(command);
    return state;
  }

  /** Returns false if there is nothing to undo. */
  undo(): boolean {
    const entry = this.#undo.pop();
    if (!entry) return false;
    const { state } = applyCommand(this.#state, entry.inverse);
    this.#state = state;
    this.#redo.push(entry);
    this.#onApply?.(entry.inverse);
    return true;
  }

  /** Returns false if there is nothing to redo. */
  redo(): boolean {
    const entry = this.#redo.pop();
    if (!entry) return false;
    const { state, inverse } = applyCommand(this.#state, entry.command);
    this.#state = state;
    this.#undo.push({ command: entry.command, inverse });
    this.#onApply?.(entry.command);
    return true;
  }

  /** Replaces the state (e.g. after loading a campaign) and clears both stacks. */
  reset(state: CampaignState): void {
    this.#state = state;
    this.#undo = [];
    this.#redo = [];
  }
}
