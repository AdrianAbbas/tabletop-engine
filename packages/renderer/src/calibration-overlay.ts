import type { Vec2 } from '@tabletop/core';

/**
 * Patterns the calibration wizard (roadmap 1.4) shows on the player output
 * instead of the map. They are drawn through the same scale, rotation, warp
 * and mirror as the map, so what the DM measures is what the map gets.
 */
export type CalibrationOverlay =
  /** Step 1: a square of `sizeMm` (the ruler length) to match against a ruler. */
  | { kind: 'square'; sizeMm: number; centerMm: Vec2; label: string }
  /** Step 2: a grid over the whole output with numbered corners for the 4-corner warp. */
  | { kind: 'corners'; gridMm: number; selected: number | null }
  /** Step 3: a grid with a row of `squares` numbered cells to measure. */
  | { kind: 'check'; gridMm: number; squares: number; label: string };
