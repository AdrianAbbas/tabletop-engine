import { z } from 'zod';
import { IdSchema, NameSchema, type Vec2 } from '../schema/common';
import { MM_PER_INCH } from '../units';
import {
  applyHomography,
  invertMat3,
  isUsableQuad,
  quadToQuad,
  rectQuad,
  type Mat3,
  type Quad,
} from './homography';

/**
 * Output calibration (roadmap 1.4): how table-mm become pixels on the player
 * display. Saved as named profiles in the app's settings folder (not in the
 * campaign: it belongs to the projector/TV setup, ADR-0007).
 *
 * The chain, in order:
 * 1. **Scale** — `pxPerMm` device pixels per table millimetre, measured by
 *    matching a projected square to a ruler. Centred on table (0, 0).
 * 2. **Rotate** — 0/90/180/270° clockwise, for a projector mounted sideways
 *    or upside down.
 * 3. **Warp** — the output rectangle is mapped onto 4 corners (fractions of
 *    the output: 0,0 = top-left, 1,1 = bottom-right) with a homography, so the
 *    image lands square on the table when the projector is at an angle. The
 *    projector's own keystone stays off.
 * 4. **Mirror** — flip left-right for rear projection (the image is seen
 *    from the other side of the screen).
 */

export const OUTPUT_CALIBRATION_VERSION = 1;

export const RotationSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type Rotation = z.infer<typeof RotationSchema>;

/** A warp corner as a fraction of the output size (may lie a little outside it). */
const CornerSchema = z.strictObject({
  x: z.number().min(-1).max(2),
  y: z.number().min(-1).max(2),
});

export const OutputGeometrySchema = z
  .strictObject({
    /** Device (physical) pixels per table millimetre. 96 px/in = 3.78. */
    pxPerMm: z.number().min(0.05).max(100),
    rotationDeg: RotationSchema,
    /** Rear projection: flip the output left-right. */
    mirror: z.boolean(),
    /** Warp corners: top-left, top-right, bottom-right, bottom-left. */
    corners: z.tuple([CornerSchema, CornerSchema, CornerSchema, CornerSchema]),
  })
  .refine((g) => isUsableQuad(g.corners as Quad), {
    message: 'the four corners must form a shape without crossed or folded edges',
  });
export type OutputGeometry = z.infer<typeof OutputGeometrySchema>;

/** The display a profile was made on (matched by name and resolution). */
export const CalibrationDisplaySchema = z.strictObject({
  name: z.string().max(200),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
});
export type CalibrationDisplay = z.infer<typeof CalibrationDisplaySchema>;

export const OutputCalibrationSchema = z.strictObject({
  version: z.literal(OUTPUT_CALIBRATION_VERSION),
  id: IdSchema,
  name: NameSchema,
  display: CalibrationDisplaySchema.nullable(),
  geometry: OutputGeometrySchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OutputCalibration = z.infer<typeof OutputCalibrationSchema>;

export interface PixelSize {
  widthPx: number;
  heightPx: number;
}

export const IDENTITY_CORNERS: OutputGeometry['corners'] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Before calibration: CSS's 96 px per inch, times the display's Windows scale. */
export function uncalibratedPxPerMm(scaleFactor: number): number {
  return (96 / MM_PER_INCH) * (scaleFactor > 0 ? scaleFactor : 1);
}

export function defaultOutputGeometry(scaleFactor = 1): OutputGeometry {
  return {
    pxPerMm: uncalibratedPxPerMm(scaleFactor),
    rotationDeg: 0,
    mirror: false,
    corners: IDENTITY_CORNERS.map((c) => ({ ...c })) as OutputGeometry['corners'],
  };
}

export function isIdentityWarp(g: OutputGeometry): boolean {
  return g.corners.every(
    (c, i) =>
      Math.abs(c.x - IDENTITY_CORNERS[i]!.x) < 1e-9 &&
      Math.abs(c.y - IDENTITY_CORNERS[i]!.y) < 1e-9,
  );
}

/** Size of the square on the output for a ruler length: the wizard's first step. */
export function squareSizePx(rulerMm: number, pxPerMm: number): number {
  return rulerMm * pxPerMm;
}

/** Scale from a projected square of `squarePx` device pixels that matches `rulerMm` on the ruler. */
export function pxPerMmFromSquare(squarePx: number, rulerMm: number): number {
  if (!(squarePx > 0) || !(rulerMm > 0)) throw new Error('size and ruler length must be positive');
  return squarePx / rulerMm;
}

/** The part of the table the (unwarped) output covers, in table-mm, centred on (0, 0). */
export function tableAreaMm(g: OutputGeometry, out: PixelSize): { width: number; height: number } {
  const w = out.widthPx / g.pxPerMm;
  const h = out.heightPx / g.pxPerMm;
  return g.rotationDeg === 90 || g.rotationDeg === 270
    ? { width: h, height: w }
    : { width: w, height: h };
}

/** Warp corners in output pixels. */
export function cornersPx(g: OutputGeometry, out: PixelSize): Quad {
  return g.corners.map((c) => ({ x: c.x * out.widthPx, y: c.y * out.heightPx })) as Quad;
}

/** The warp: unwarped output pixels → warped output pixels. */
export function warpMatrix(g: OutputGeometry, out: PixelSize): Mat3 {
  return quadToQuad(rectQuad(out.widthPx, out.heightPx), cornersPx(g, out));
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Steps 1–2: table-mm → unwarped output pixels (same maths as the renderer's view). */
export function tableToFlat(g: OutputGeometry, out: PixelSize, p: Vec2): Vec2 {
  const c = Math.cos(rad(g.rotationDeg));
  const s = Math.sin(rad(g.rotationDeg));
  const dx = p.x * g.pxPerMm;
  const dy = p.y * g.pxPerMm;
  return { x: out.widthPx / 2 + dx * c - dy * s, y: out.heightPx / 2 + dx * s + dy * c };
}

/** The whole chain: table-mm → device pixel on the player display. */
export function tableToOutput(g: OutputGeometry, out: PixelSize, p: Vec2): Vec2 {
  const w = applyHomography(warpMatrix(g, out), tableToFlat(g, out, p));
  return g.mirror ? { x: out.widthPx - w.x, y: w.y } : w;
}

/** Inverse of `tableToOutput`: which table point a device pixel shows. */
export function outputToTable(g: OutputGeometry, out: PixelSize, px: Vec2): Vec2 {
  const m = g.mirror ? { x: out.widthPx - px.x, y: px.y } : px;
  const f = applyHomography(invertMat3(warpMatrix(g, out)), m);
  const dx = (f.x - out.widthPx / 2) / g.pxPerMm;
  const dy = (f.y - out.heightPx / 2) / g.pxPerMm;
  const c = Math.cos(rad(-g.rotationDeg));
  const s = Math.sin(rad(-g.rotationDeg));
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** Moves one warp corner by a number of device pixels (wizard arrow keys / dragging). */
export function moveCorner(
  g: OutputGeometry,
  out: PixelSize,
  index: number,
  dxPx: number,
  dyPx: number,
): OutputGeometry {
  const corners = g.corners.map((c, i) =>
    i === index ? { x: c.x + dxPx / out.widthPx, y: c.y + dyPx / out.heightPx } : { ...c },
  ) as OutputGeometry['corners'];
  return { ...g, corners };
}

/** Does a profile belong to this display (same name and resolution)? */
export function matchesDisplay(
  d: CalibrationDisplay | null,
  display: { name: string; widthPx: number; heightPx: number },
): boolean {
  return (
    d !== null &&
    d.name === display.name &&
    d.widthPx === display.widthPx &&
    d.heightPx === display.heightPx
  );
}
