import { z } from 'zod';
import type { CampaignState } from './schema/campaign';
import {
  IdSchema,
  ColorSchema,
  OpacitySchema,
  PositiveMmSchema,
  Vec2Schema,
} from './schema/common';
import { FogSchema } from './schema/fog';
import { GridSchema } from './schema/grid';
import { LayerIdSchema, LayersSchema } from './schema/layers';
import { MapMediaSchema, type MapItem } from './schema/map';
import type { Scene } from './schema/scene';

/**
 * The player payload: the ONLY data that ever crosses to the player window
 * (CLAUDE.md "Architecture invariants", roadmap 1.2).
 *
 * It is built by allow-listing: `publish()` copies the fields listed here one
 * by one and nothing else. A field added to the scene model later is therefore
 * DM-only until someone adds it here on purpose (and the allow-list test in
 * `publish.test.ts` fails until they also add it there).
 *
 * Stripped today: scene name and DM notes, map names, maps the DM has hidden,
 * maps on hidden layers, every scene that is not the active one, and anything
 * edited after the last publish (the engine keeps the last payload until the
 * DM publishes again). Tokens, walls and lights arrive in Milestone 2 and must
 * go through the same filter (hidden tokens, HP and walls-as-data stay out).
 */
export const PLAYER_PAYLOAD_VERSION = 1;

export const PublishedMapSchema = z.strictObject({
  id: IdSchema,
  layer: LayerIdSchema,
  media: MapMediaSchema,
  asset: z.string().min(1).max(1024),
  centerMm: Vec2Schema,
  widthMm: PositiveMmSchema,
  heightMm: PositiveMmSchema,
  rotationDeg: z.number(),
  opacity: OpacitySchema,
  loop: z.boolean(),
});
export type PublishedMap = z.infer<typeof PublishedMapSchema>;

export const PublishedSceneSchema = z.strictObject({
  id: IdSchema,
  backgroundColor: ColorSchema,
  grid: GridSchema,
  layers: LayersSchema,
  /** Visible maps on visible layers only, in draw order. */
  maps: z.array(PublishedMapSchema),
  fog: FogSchema,
});
export type PublishedScene = z.infer<typeof PublishedSceneSchema>;

export const PlayerPayloadSchema = z.strictObject({
  payloadVersion: z.literal(PLAYER_PAYLOAD_VERSION),
  /** Increases by one with every publish, so the player can drop stale messages. */
  revision: z.number().int().min(0),
  /** The published scene, or null when nothing is on the table. */
  scene: PublishedSceneSchema.nullable(),
});
export type PlayerPayload = z.infer<typeof PlayerPayloadSchema>;

/** The payload shown before the DM has published anything. */
export function emptyPlayerPayload(revision = 0): PlayerPayload {
  return { payloadVersion: PLAYER_PAYLOAD_VERSION, revision, scene: null };
}

function publishMap(map: MapItem): PublishedMap {
  return {
    id: map.id,
    layer: map.layer,
    media: map.media,
    asset: map.asset,
    centerMm: { x: map.centerMm.x, y: map.centerMm.y },
    widthMm: map.widthMm,
    heightMm: map.heightMm,
    rotationDeg: map.rotationDeg,
    opacity: map.opacity,
    loop: map.loop,
  };
}

/**
 * The player's view of one scene (visible maps on visible layers, no DM-only
 * fields). Also used by the DM preview so it shows what players will see.
 */
export function publishScene(scene: Scene): PublishedScene {
  const layers = scene.layers;
  return {
    id: scene.id,
    backgroundColor: scene.backgroundColor,
    grid: { ...scene.grid, originMm: { ...scene.grid.originMm } },
    layers: {
      background: { ...layers.background },
      map: { ...layers.map },
      foreground: { ...layers.foreground },
    },
    maps: scene.maps.filter((m) => m.visible && layers[m.layer].visible).map(publishMap),
    // Fog shapes are what the players are allowed to see; deep-copied so the
    // payload never aliases engine state.
    fog: JSON.parse(JSON.stringify(scene.fog)) as Scene['fog'],
  };
}

/**
 * Builds the player payload from the DM's working state: the active scene,
 * filtered to what players may see. Pure; never mutates `state`. The result is
 * validated against the strict schema, so an unexpected field throws instead
 * of reaching the player.
 */
export function publish(state: CampaignState, revision: number): PlayerPayload {
  const activeId = state.campaign.activeSceneId;
  const scene = activeId === null ? undefined : state.scenes[activeId];
  const payload: PlayerPayload = {
    payloadVersion: PLAYER_PAYLOAD_VERSION,
    revision,
    scene: scene ? publishScene(scene) : null,
  };
  return PlayerPayloadSchema.parse(payload);
}
