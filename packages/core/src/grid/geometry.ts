import type { Vec2 } from '../schema/common';
import type { Grid } from '../schema/grid';

/**
 * Grid geometry in table-mm (pure, no rendering). The renderer draws the
 * segments returned here; later steps use the same maths for snapping and
 * measuring (cell ↔ position).
 *
 * Conventions (see `GridSchema`):
 * - square: `sizeMm` = side of a cell; `originMm` = a grid corner.
 * - hex-flat / hex-pointy: `sizeMm` = distance between opposite flat sides
 *   (one cell of movement); `originMm` = the centre of cell (0, 0).
 *   Flat-top hexes have flat sides at the top and bottom; pointy-top hexes
 *   have flat sides left and right. Cells use axial coordinates (q, r).
 * - gridless: nothing is drawn; `sizeMm` still defines one "square" for
 *   distances and map sizes.
 */

export interface Segment {
  a: Vec2;
  b: Vec2;
}

export interface RectMm {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Hex {
  q: number;
  r: number;
}

/** Above this many lines/cells the grid is too dense to see; nothing is drawn. */
export const MAX_GRID_ELEMENTS = 20_000;

const SQRT3 = Math.sqrt(3);

/** Corner radius (centre → vertex) of a hex whose flat sides are `sizeMm` apart. */
export function hexRadius(sizeMm: number): number {
  return sizeMm / SQRT3;
}

/** Centre of hex cell (q, r) in table-mm. */
export function hexCenter(grid: Grid, hex: Hex): Vec2 {
  const s = grid.sizeMm;
  const o = grid.originMm;
  if (grid.type === 'hex-flat') {
    // Columns 1.5 R apart, rows `s` apart, odd columns shifted half a row (axial).
    const R = hexRadius(s);
    return { x: o.x + 1.5 * R * hex.q, y: o.y + s * (hex.r + hex.q / 2) };
  }
  // hex-pointy: rows 1.5 R apart, cells `s` apart in a row.
  const R = hexRadius(s);
  return { x: o.x + s * (hex.q + hex.r / 2), y: o.y + 1.5 * R * hex.r };
}

/** The 6 corners of a hex cell, clockwise (y down) starting from the right/top-right. */
export function hexCorners(grid: Grid, hex: Hex): Vec2[] {
  const c = hexCenter(grid, hex);
  const R = hexRadius(grid.sizeMm);
  const start = grid.type === 'hex-flat' ? 0 : -30;
  const out: Vec2[] = [];
  for (let i = 0; i < 6; i++) {
    const a = ((start + 60 * i) * Math.PI) / 180;
    out.push({ x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
  }
  return out;
}

/** Rounds fractional axial coordinates to the nearest cell. */
function roundHex(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq + 0, r: rr + 0 };
}

/** The hex cell containing a table point. */
export function hexAt(grid: Grid, p: Vec2): Hex {
  const R = hexRadius(grid.sizeMm);
  const x = p.x - grid.originMm.x;
  const y = p.y - grid.originMm.y;
  if (grid.type === 'hex-flat') {
    const q = ((2 / 3) * x) / R;
    const r = ((-1 / 3) * x + (SQRT3 / 3) * y) / R;
    return roundHex(q, r);
  }
  const q = ((SQRT3 / 3) * x - (1 / 3) * y) / R;
  const r = ((2 / 3) * y) / R;
  return roundHex(q, r);
}

/** The square cell (column, row) containing a table point. */
export function squareAt(grid: Grid, p: Vec2): { col: number; row: number } {
  return {
    col: Math.floor((p.x - grid.originMm.x) / grid.sizeMm),
    row: Math.floor((p.y - grid.originMm.y) / grid.sizeMm),
  };
}

/** Square grid lines covering `rect` (each line once, from edge to edge of the covered cells). */
export function squareGridSegments(grid: Grid, rect: RectMm): Segment[] | null {
  const s = grid.sizeMm;
  const ox = grid.originMm.x;
  const oy = grid.originMm.y;
  const c0 = Math.floor((rect.minX - ox) / s);
  const c1 = Math.ceil((rect.maxX - ox) / s);
  const r0 = Math.floor((rect.minY - oy) / s);
  const r1 = Math.ceil((rect.maxY - oy) / s);
  if (c1 - c0 + (r1 - r0) + 2 > MAX_GRID_ELEMENTS) return null;
  const x0 = ox + c0 * s;
  const x1 = ox + c1 * s;
  const y0 = oy + r0 * s;
  const y1 = oy + r1 * s;
  const out: Segment[] = [];
  for (let c = c0; c <= c1; c++) {
    const x = ox + c * s;
    out.push({ a: { x, y: y0 }, b: { x, y: y1 } });
  }
  for (let r = r0; r <= r1; r++) {
    const y = oy + r * s;
    out.push({ a: { x: x0, y }, b: { x: x1, y } });
  }
  return out;
}

/**
 * Hex grid edges covering `rect`. Each edge is shared by two cells; every cell
 * contributes only 3 of its 6 edges (consecutive ones), so each edge is drawn
 * exactly once and semi-transparent lines don't get darker where cells meet.
 */
export function hexGridSegments(grid: Grid, rect: RectMm): Segment[] | null {
  const R = hexRadius(grid.sizeMm);
  // Cells whose centre is within one radius outside the rect can touch it.
  const pad = R * 2;
  const corners = [
    { x: rect.minX - pad, y: rect.minY - pad },
    { x: rect.maxX + pad, y: rect.minY - pad },
    { x: rect.minX - pad, y: rect.maxY + pad },
    { x: rect.maxX + pad, y: rect.maxY + pad },
  ].map((p) => hexAt(grid, p));
  const qs = corners.map((h) => h.q);
  const rs = corners.map((h) => h.r);
  const q0 = Math.min(...qs);
  const q1 = Math.max(...qs);
  const r0 = Math.min(...rs);
  const r1 = Math.max(...rs);
  if ((q1 - q0 + 1) * (r1 - r0 + 1) > MAX_GRID_ELEMENTS) return null;
  const out: Segment[] = [];
  for (let q = q0; q <= q1; q++) {
    for (let r = r0; r <= r1; r++) {
      const c = hexCenter(grid, { q, r });
      if (c.x < rect.minX - pad || c.x > rect.maxX + pad) continue;
      if (c.y < rect.minY - pad || c.y > rect.maxY + pad) continue;
      const v = hexCorners(grid, { q, r });
      for (let i = 0; i < 3; i++) out.push({ a: v[i]!, b: v[i + 1]! });
    }
  }
  return out;
}

/** Lines to draw for the grid over `rect`; `null` when too dense to draw; `[]` when gridless. */
export function gridSegments(grid: Grid, rect: RectMm): Segment[] | null {
  if (grid.type === 'gridless') return [];
  if (grid.type === 'square') return squareGridSegments(grid, rect);
  return hexGridSegments(grid, rect);
}
