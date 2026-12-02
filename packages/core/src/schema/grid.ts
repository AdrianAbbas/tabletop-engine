import { z } from 'zod';
import { MM_PER_INCH } from '../units';
import { ColorSchema, OpacitySchema, PositiveMmSchema, Vec2Schema } from './common';

/**
 * Grid kinds. For hex grids `sizeMm` is the distance between opposite flat
 * sides (one "square" of movement). `gridless` hides the grid but keeps
 * `sizeMm` for distance measurement.
 */
export const GridTypeSchema = z.enum(['square', 'hex-flat', 'hex-pointy', 'gridless']);
export type GridType = z.infer<typeof GridTypeSchema>;

export const GridSchema = z.strictObject({
  type: GridTypeSchema,
  /** Size of one cell on the table, in mm. 25.4 = 1 inch. */
  sizeMm: PositiveMmSchema.max(1000),
  /** Table-mm position of a grid corner (square) or cell centre (hex). */
  originMm: Vec2Schema,
  color: ColorSchema,
  opacity: OpacitySchema,
  lineWidthMm: PositiveMmSchema.max(50),
});
export type Grid = z.infer<typeof GridSchema>;

export function createDefaultGrid(): Grid {
  return {
    type: 'square',
    sizeMm: MM_PER_INCH,
    originMm: { x: 0, y: 0 },
    color: '#000000',
    opacity: 0.5,
    lineWidthMm: 0.5,
  };
}
