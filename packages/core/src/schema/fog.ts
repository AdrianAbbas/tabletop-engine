import { z } from 'zod';
import { IdSchema, PositiveMmSchema, Vec2Schema } from './common';

/**
 * Manual fog of war as an ordered list of reveal/hide operations on top of an
 * initial state. All shapes are in table-mm. The renderer (roadmap 1.5)
 * rasterises them; a later schema version may add a raster snapshot to
 * compact long operation lists.
 */
export const FogShapeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rect'),
    /** Corner with the smallest x and y. */
    minMm: Vec2Schema,
    widthMm: PositiveMmSchema,
    heightMm: PositiveMmSchema,
  }),
  z.strictObject({
    kind: z.literal('circle'),
    centerMm: Vec2Schema,
    radiusMm: PositiveMmSchema,
  }),
  z.strictObject({
    kind: z.literal('polygon'),
    pointsMm: z.array(Vec2Schema).min(3),
  }),
  z.strictObject({
    /** A brush stroke: a polyline with a round brush of `radiusMm`. */
    kind: z.literal('stroke'),
    pointsMm: z.array(Vec2Schema).min(1),
    radiusMm: PositiveMmSchema,
  }),
]);
export type FogShape = z.infer<typeof FogShapeSchema>;

export const FogModeSchema = z.enum(['reveal', 'hide']);
export type FogMode = z.infer<typeof FogModeSchema>;

export const FogOperationSchema = z.strictObject({
  id: IdSchema,
  mode: FogModeSchema,
  shape: FogShapeSchema,
});
export type FogOperation = z.infer<typeof FogOperationSchema>;

export const FogInitialSchema = z.enum(['hidden', 'revealed']);
export type FogInitial = z.infer<typeof FogInitialSchema>;

export const FogSchema = z
  .strictObject({
    enabled: z.boolean(),
    /** State of the whole table before any operation: "hide all" / "reveal all". */
    initial: FogInitialSchema,
    operations: z.array(FogOperationSchema),
  })
  .superRefine((fog, ctx) => {
    const seen = new Set<string>();
    for (const op of fog.operations) {
      if (seen.has(op.id)) {
        ctx.addIssue({ code: 'custom', message: `duplicate fog operation id "${op.id}"` });
      }
      seen.add(op.id);
    }
  });
export type Fog = z.infer<typeof FogSchema>;

/**
 * New scenes start with fog off, so a map the DM adds is visible on the table
 * right away. Turning fog on covers the whole table ("hidden"); the DM then
 * reveals what the players may see.
 */
export function createDefaultFog(): Fog {
  return { enabled: false, initial: 'hidden', operations: [] };
}
