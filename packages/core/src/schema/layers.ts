import { z } from 'zod';
import { OpacitySchema } from './common';

/**
 * Map layers, bottom → top (ARCHITECTURE §3.3 items 1–3). Within a layer,
 * maps are drawn in the order they appear in `Scene.maps`.
 */
export const LAYER_IDS = ['background', 'map', 'foreground'] as const;
export const LayerIdSchema = z.enum(LAYER_IDS);
export type LayerId = z.infer<typeof LayerIdSchema>;

export const LayerSettingsSchema = z.strictObject({
  visible: z.boolean(),
  opacity: OpacitySchema,
});
export type LayerSettings = z.infer<typeof LayerSettingsSchema>;

export const LayersSchema = z.strictObject({
  background: LayerSettingsSchema,
  map: LayerSettingsSchema,
  foreground: LayerSettingsSchema,
});
export type Layers = z.infer<typeof LayersSchema>;

export function createDefaultLayers(): Layers {
  return {
    background: { visible: true, opacity: 1 },
    map: { visible: true, opacity: 1 },
    foreground: { visible: true, opacity: 1 },
  };
}
