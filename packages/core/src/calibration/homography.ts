import type { Vec2 } from '../schema/common';

/**
 * 2D projective transforms (homographies), pure maths.
 *
 * A homography maps any 4 points to any other 4 points (no three on a line)
 * and keeps straight lines straight. The output warp uses one to correct
 * perspective: the rectangle the app draws is mapped onto the 4 corners the
 * DM dragged, so the image lands square on the table even when the projector
 * looks at it from an angle (roadmap 1.4, ADR-0007).
 *
 * Matrices are row-major 3×3: [a, b, c, d, e, f, g, h, i] maps (x, y) to
 * ((a x + b y + c) / w, (d x + e y + f) / w) with w = g x + h y + i.
 */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Vec2, Vec2, Vec2, Vec2];

export const IDENTITY_MAT3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function applyHomography(m: Mat3, p: Vec2): Vec2 {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / w,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / w,
  };
}

export function multiplyMat3(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
    }
  }
  return out as Mat3;
}

export function invertMat3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('the transform cannot be inverted');
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}

/** Maps the unit square (0,0)-(1,0)-(1,1)-(0,1) onto `q` (Heckbert's closed form). */
export function unitSquareToQuad(q: Quad): Mat3 {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  if (Math.abs(sx) < 1e-12 && Math.abs(sy) < 1e-12) {
    // Parallelogram: affine.
    return [p1.x - p0.x, p3.x - p0.x, p0.x, p1.y - p0.y, p3.y - p0.y, p0.y, 0, 0, 1];
  }
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-12) throw new Error('the corners are degenerate');
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [
    p1.x - p0.x + g * p1.x,
    p3.x - p0.x + h * p3.x,
    p0.x,
    p1.y - p0.y + g * p1.y,
    p3.y - p0.y + h * p3.y,
    p0.y,
    g,
    h,
    1,
  ];
}

/** The homography mapping quad `from` onto quad `to` (corner i → corner i). */
export function quadToQuad(from: Quad, to: Quad): Mat3 {
  return multiplyMat3(unitSquareToQuad(to), invertMat3(unitSquareToQuad(from)));
}

/** The axis-aligned rectangle (0,0)-(w,h) as a quad. */
export function rectQuad(width: number, height: number): Quad {
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
}

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * True when the quad is convex and its corners go round in the same direction
 * as a rectangle's (no twisted or folded corners) — only those make a usable warp.
 */
export function isUsableQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i]!, q[(i + 1) % 4]!, q[(i + 2) % 4]!);
    if (Math.abs(c) < 1e-9) return false;
    const s = Math.sign(c);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  // Same winding as rectQuad (clockwise on screen, y down → positive cross).
  return sign > 0;
}

/**
 * Vertex positions for drawing a warped image as a grid of `cols × rows`
 * cells (what the GPU draws: each cell is two flat triangles, so straight
 * lines bend very slightly inside a cell). Returns x, y pairs row by row for
 * the (cols + 1) × (rows + 1) vertices of the rectangle `width × height`.
 */
export function warpMeshVertices(
  m: Mat3,
  width: number,
  height: number,
  cols: number,
  rows: number,
): Float32Array {
  const out = new Float32Array((cols + 1) * (rows + 1) * 2);
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const p = applyHomography(m, { x: (i / cols) * width, y: (j / rows) * height });
      out[k++] = p.x;
      out[k++] = p.y;
    }
  }
  return out;
}

/**
 * Largest distance (in output pixels) between where the exact homography
 * puts a point and where the `cols × rows` triangle mesh puts it, sampled
 * inside every cell. Used by tests to choose the mesh density.
 */
export function warpMeshError(
  m: Mat3,
  width: number,
  height: number,
  cols: number,
  rows: number,
): number {
  let worst = 0;
  const cw = width / cols;
  const ch = height / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x0 = i * cw;
      const y0 = j * ch;
      const p00 = applyHomography(m, { x: x0, y: y0 });
      const p10 = applyHomography(m, { x: x0 + cw, y: y0 });
      const p01 = applyHomography(m, { x: x0, y: y0 + ch });
      const p11 = applyHomography(m, { x: x0 + cw, y: y0 + ch });
      // Sample points in both triangles of the cell.
      for (const [u, v] of [
        [0.25, 0.25],
        [0.4, 0.4],
        [0.75, 0.75],
        [0.6, 0.6],
        [0.5, 0.5],
        [0.2, 0.6],
        [0.8, 0.4],
      ] as const) {
        const exact = applyHomography(m, { x: x0 + u * cw, y: y0 + v * ch });
        // The mesh splits each cell along its top-right → bottom-left diagonal
        // (as PixiJS's PlaneGeometry does); interpolate inside that triangle.
        const approx =
          u + v <= 1
            ? {
                x: p00.x + u * (p10.x - p00.x) + v * (p01.x - p00.x),
                y: p00.y + u * (p10.y - p00.y) + v * (p01.y - p00.y),
              }
            : {
                x: p11.x + (1 - u) * (p01.x - p11.x) + (1 - v) * (p10.x - p11.x),
                y: p11.y + (1 - u) * (p01.y - p11.y) + (1 - v) * (p10.y - p11.y),
              };
        worst = Math.max(worst, Math.hypot(exact.x - approx.x, exact.y - approx.y));
      }
    }
  }
  return worst;
}
