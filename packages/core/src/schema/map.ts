import { z } from 'zod';
import { IdSchema, NameSchema, OpacitySchema, PositiveMmSchema, Vec2Schema } from './common';
import { LayerIdSchema } from './layers';

export const MapMediaSchema = z.enum(['image', 'video']);
export type MapMedia = z.infer<typeof MapMediaSchema>;

/**
 * A map image or video placed on the table. Its placement is in table-mm:
 * the renderer stretches the asset to `widthMm × heightMm`, centred on
 * `centerMm`, rotated by `rotationDeg` (clockwise as seen by the DM).
 */
export const MapItemSchema = z.strictObject({
  id: IdSchema,
  name: NameSchema,
  layer: LayerIdSchema,
  media: MapMediaSchema,
  /** Path of the asset relative to the campaign's `assets/` folder. */
  asset: z.string().min(1).max(1024),
  centerMm: Vec2Schema,
  widthMm: PositiveMmSchema,
  heightMm: PositiveMmSchema,
  rotationDeg: z.number(),
  opacity: OpacitySchema,
  visible: z.boolean(),
  /** Videos only: loop playback seamlessly. Ignored for images. */
  loop: z.boolean(),
});
export type MapItem = z.infer<typeof MapItemSchema>;

/** Fields of a map that `map.update` may change (everything except its id). */
export const MapPatchSchema = MapItemSchema.omit({ id: true }).partial();
export type MapPatch = z.infer<typeof MapPatchSchema>;
