import { z } from 'zod';
import { ColorSchema, IdSchema, NameSchema, SCHEMA_VERSION, type Id } from './common';
import { FogSchema, createDefaultFog } from './fog';
import { GridSchema, createDefaultGrid } from './grid';
import { LayersSchema, createDefaultLayers } from './layers';
import { MapItemSchema } from './map';

/** One scene/battle map. Stored as `scenes/<id>.json` (roadmap 1.6). */
export const SceneSchema = z
  .strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: IdSchema,
    name: NameSchema,
    /** Scene library folder (`campaign.folders`), or null = not in a folder. v2. */
    folderId: IdSchema.nullable(),
    /** DM-only notes. Never part of the player payload (roadmap 1.2). */
    notes: z.string().max(100_000),
    backgroundColor: ColorSchema,
    grid: GridSchema,
    layers: LayersSchema,
    /** Maps in draw order (bottom first) within their layer. */
    maps: z.array(MapItemSchema),
    fog: FogSchema,
  })
  .superRefine((scene, ctx) => {
    const seen = new Set<string>();
    for (const map of scene.maps) {
      if (seen.has(map.id)) {
        ctx.addIssue({ code: 'custom', message: `duplicate map id "${map.id}"` });
      }
      seen.add(map.id);
    }
  });
export type Scene = z.infer<typeof SceneSchema>;

/** Scene fields that `scene.update` may change. */
export const ScenePatchSchema = z
  .strictObject({ name: NameSchema, notes: z.string().max(100_000), backgroundColor: ColorSchema })
  .partial();
export type ScenePatch = z.infer<typeof ScenePatchSchema>;

export function createScene(init: { id: Id; name: string }): Scene {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: init.id,
    name: init.name,
    folderId: null,
    notes: '',
    backgroundColor: '#000000',
    grid: createDefaultGrid(),
    layers: createDefaultLayers(),
    maps: [],
    fog: createDefaultFog(),
  };
}
