import {
  CommandSchema,
  History,
  emptyPlayerPayload,
  publish,
  publishScene,
  PlayerPayloadSchema,
  type CampaignState,
  type PlayerPayload,
} from '@tabletop/core';
import type { EngineSnapshot } from '../shared/api';

type Listener<T> = (value: T) => void;

/**
 * The engine: the single owner of scene state (ARCHITECTURE §3.1). It runs in
 * the Electron main process but has no Electron imports, so it is unit-tested
 * directly.
 *
 * - The DM window sends commands; they change the *working* state only.
 * - `publish()` filters the working state into a player payload. The players
 *   keep the last published payload until the DM publishes again, so
 *   unpublished edits never reach them.
 * - "Auto-publish fog" (live play, roadmap 1.5): after every change, the fog
 *   of the scene the players see is sent on its own: the last published
 *   payload with only its fog replaced. Every other unpublished edit still
 *   waits for Publish.
 */
export class Engine {
  readonly #history: History;
  #published: PlayerPayload;
  #revision = 0;
  #unpublished = false;
  #autoPublishFog = false;
  readonly #dmListeners = new Set<Listener<EngineSnapshot>>();
  readonly #playerListeners = new Set<Listener<PlayerPayload>>();

  constructor(initial: CampaignState) {
    this.#history = new History(initial);
    this.#published = emptyPlayerPayload(0);
  }

  get state(): CampaignState {
    return this.#history.state;
  }

  /** The payload the players currently have. */
  get playerPayload(): PlayerPayload {
    return this.#published;
  }

  snapshot(): EngineSnapshot {
    return {
      state: this.#history.state,
      canUndo: this.#history.canUndo,
      canRedo: this.#history.canRedo,
      hasUnpublishedChanges: this.#unpublished,
      publishedRevision: this.#published.revision,
      autoPublishFog: this.#autoPublishFog,
    };
  }

  /** Validates an untrusted command (it arrives over IPC) and applies it. */
  execute(command: unknown): EngineSnapshot {
    this.#history.execute(CommandSchema.parse(command));
    return this.#changed();
  }

  undo(): EngineSnapshot {
    return this.#history.undo() ? this.#changed() : this.snapshot();
  }

  redo(): EngineSnapshot {
    return this.#history.redo() ? this.#changed() : this.snapshot();
  }

  publish(): EngineSnapshot {
    this.#revision += 1;
    this.#published = publish(this.#history.state, this.#revision);
    this.#unpublished = false;
    for (const l of this.#playerListeners) l(this.#published);
    return this.#emitDm();
  }

  /** Live play: fog changes reach the players without Publish (nothing else does). */
  setAutoPublishFog(on: boolean): EngineSnapshot {
    this.#autoPublishFog = on;
    if (on) this.#publishFog();
    return this.#emitDm();
  }

  /**
   * Sends the working fog of the published scene to the players, keeping
   * everything else as last published. Does nothing if the players see no
   * scene, that scene no longer exists, or its fog hasn't changed.
   */
  #publishFog(): void {
    const shown = this.#published.scene;
    const scene = shown ? this.#history.state.scenes[shown.id] : undefined;
    if (!shown || !scene) return;
    const fog = publishScene(scene).fog;
    if (JSON.stringify(fog) === JSON.stringify(shown.fog)) return;
    this.#revision += 1;
    this.#published = PlayerPayloadSchema.parse({
      ...this.#published,
      revision: this.#revision,
      scene: { ...shown, fog },
    });
    for (const l of this.#playerListeners) l(this.#published);
    // Still unpublished if anything besides the fog differs from what the players have.
    const full = publish(this.#history.state, this.#revision);
    this.#unpublished = JSON.stringify(full.scene) !== JSON.stringify(this.#published.scene);
  }

  onDmSnapshot(listener: Listener<EngineSnapshot>): () => void {
    this.#dmListeners.add(listener);
    return () => this.#dmListeners.delete(listener);
  }

  /** Player listeners only ever receive published payloads. */
  onPlayerPayload(listener: Listener<PlayerPayload>): () => void {
    this.#playerListeners.add(listener);
    return () => this.#playerListeners.delete(listener);
  }

  #changed(): EngineSnapshot {
    this.#unpublished = true;
    if (this.#autoPublishFog) this.#publishFog();
    return this.#emitDm();
  }

  #emitDm(): EngineSnapshot {
    const snap = this.snapshot();
    for (const l of this.#dmListeners) l(snap);
    return snap;
  }
}
