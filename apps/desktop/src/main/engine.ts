import {
  CommandSchema,
  History,
  emptyPlayerPayload,
  publish,
  publishScene,
  PlayerPayloadSchema,
  type CampaignState,
  type Command,
  type PlayerPayload,
  type Scene,
} from '@tabletop/core';
import type { EngineSnapshot, PreloadMedia, SceneSummary } from '../shared/api';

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
  readonly #appliedListeners = new Set<Listener<Command>>();

  constructor(initial: CampaignState) {
    this.#history = new History(initial, {
      onApply: (c) => {
        for (const l of this.#appliedListeners) l(c);
      },
    });
    this.#published = emptyPlayerPayload(0);
  }

  /**
   * Replaces the whole state (a campaign was opened). Undo history starts
   * empty; the players see nothing until the DM publishes from this campaign.
   */
  load(state: CampaignState): EngineSnapshot {
    this.#history.reset(state);
    this.#unpublished = state.campaign.activeSceneId !== null;
    // Clear the players' view if they were shown something from another campaign.
    if (this.#published.scene !== null || this.#revision > 0) {
      this.#revision += 1;
      this.#published = emptyPlayerPayload(this.#revision);
      for (const l of this.#playerListeners) l(this.#published);
    }
    return this.#emitDm();
  }

  /** Every command that changed the state, in order (for the autosave journal). */
  onApplied(listener: Listener<Command>): () => void {
    this.#appliedListeners.add(listener);
    return () => this.#appliedListeners.delete(listener);
  }

  get state(): CampaignState {
    return this.#history.state;
  }

  /** The payload the players currently have. */
  get playerPayload(): PlayerPayload {
    return this.#published;
  }

  /**
   * What the DM window gets after every change. Only the scene being edited
   * travels in full (a campaign can hold many large scenes; sending them all
   * on every brush stroke would make the DM window stutter); the rest is a
   * summary per scene.
   */
  snapshot(): EngineSnapshot {
    const state = this.#history.state;
    const active = state.campaign.activeSceneId;
    const scenes: Record<string, Scene> = {};
    if (active && state.scenes[active]) scenes[active] = state.scenes[active];
    const library: SceneSummary[] = state.campaign.sceneIds.map((id) => {
      const s = state.scenes[id]!;
      return { id, name: s.name, folderId: s.folderId, maps: s.maps.length };
    });
    const at = active ? state.campaign.sceneIds.indexOf(active) : -1;
    return {
      state: { campaign: state.campaign, scenes },
      library,
      publishedSceneId: this.#published.scene?.id ?? null,
      neighbourMedia:
        at < 0
          ? []
          : mediaOf(state, [state.campaign.sceneIds[at - 1], state.campaign.sceneIds[at + 1]]),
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

  /**
   * What the player window should load ahead of time: the visible maps of the
   * scene the DM is editing (it is usually published next) and of the scene
   * after the one on the table. Only content-addressed file ids and the loop
   * setting cross to the player (ADR 0013): no names, notes, hidden maps or
   * placement. Nothing is shown until it is published.
   */
  playerPreload(): PreloadMedia[] {
    const state = this.#history.state;
    const shown = this.#published.scene?.id ?? null;
    const ids = state.campaign.sceneIds;
    const next = shown ? ids[ids.indexOf(shown) + 1] : ids[0];
    const active = state.campaign.activeSceneId;
    return mediaOf(state, [active !== shown ? active : undefined, next]);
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

/** Visible maps (as published) of the given scenes, each file once. */
function mediaOf(state: CampaignState, ids: (string | null | undefined)[]): PreloadMedia[] {
  const out = new Map<string, PreloadMedia>();
  for (const id of ids) {
    const scene = id ? state.scenes[id] : undefined;
    if (!scene) continue;
    for (const m of publishScene(scene).maps) {
      out.set(`${m.loop}:${m.asset}`, { asset: m.asset, loop: m.loop });
    }
  }
  return [...out.values()];
}
