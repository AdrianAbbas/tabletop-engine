import { describe, expect, it } from 'vitest';
import { createDefaultGrid, type Grid } from '../schema/grid';
import {
  gridSegments,
  hexAt,
  hexCenter,
  hexCorners,
  hexGridSegments,
  hexRadius,
  squareAt,
  squareGridSegments,
  type Segment,
} from './geometry';

const grid = (patch: Partial<Grid>): Grid => ({ ...createDefaultGrid(), ...patch });
const RECT = { minX: -100, minY: -60, maxX: 100, maxY: 60 };
const key = (s: Segment) => {
  const r = (n: number) => Math.round(n * 1000) / 1000 + 0;
  const a = `${r(s.a.x)},${r(s.a.y)}`;
  const b = `${r(s.b.x)},${r(s.b.y)}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};
const len = (s: Segment) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);

describe('square grid', () => {
  it('puts lines exactly one cell apart, through the origin, covering the area', () => {
    const g = grid({ type: 'square', sizeMm: 25.4, originMm: { x: 3, y: -2 } });
    const segs = squareGridSegments(g, RECT)!;
    const xs = segs.filter((s) => s.a.x === s.b.x).map((s) => s.a.x);
    const ys = segs.filter((s) => s.a.y === s.b.y).map((s) => s.a.y);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(25.4, 9);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(25.4, 9);
    expect(xs.some((x) => Math.abs(x - 3) < 1e-9)).toBe(true);
    expect(ys.some((y) => Math.abs(y + 2) < 1e-9)).toBe(true);
    expect(Math.min(...xs)).toBeLessThanOrEqual(RECT.minX);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(RECT.maxX);
    expect(Math.min(...ys)).toBeLessThanOrEqual(RECT.minY);
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(RECT.maxY);
  });

  it('12 squares of a 1-inch grid measure 12 inches (304.8 mm)', () => {
    const g = grid({ type: 'square', sizeMm: 25.4 });
    const xs = squareGridSegments(g, { minX: 0, minY: 0, maxX: 305, maxY: 10 })!
      .filter((s) => s.a.x === s.b.x)
      .map((s) => s.a.x);
    expect(xs[12]! - xs[0]!).toBeCloseTo(304.8, 9);
  });

  it('finds the cell under a point', () => {
    const g = grid({ type: 'square', sizeMm: 10, originMm: { x: 5, y: 5 } });
    expect(squareAt(g, { x: 5, y: 5 })).toEqual({ col: 0, row: 0 });
    expect(squareAt(g, { x: 4.9, y: 15.1 })).toEqual({ col: -1, row: 1 });
  });

  it('refuses to draw an absurdly dense grid', () => {
    const g = grid({ type: 'square', sizeMm: 0.01 });
    expect(squareGridSegments(g, { minX: 0, minY: 0, maxX: 1000, maxY: 1000 })).toBeNull();
  });
});

describe.each(['hex-flat', 'hex-pointy'] as const)('%s grid', (type) => {
  const g = grid({ type, sizeMm: 25.4, originMm: { x: 1, y: 2 } });

  it('has flat sides exactly `sizeMm` apart and equal sides', () => {
    const v = hexCorners(g, { q: 0, r: 0 });
    const sides = v.map((p, i) => Math.hypot(v[(i + 1) % 6]!.x - p.x, v[(i + 1) % 6]!.y - p.y));
    for (const s of sides) expect(s).toBeCloseTo(hexRadius(25.4), 9);
    // Flat-to-flat = distance between opposite side midpoints.
    const mid = (i: number) => ({
      x: (v[i]!.x + v[(i + 1) % 6]!.x) / 2,
      y: (v[i]!.y + v[(i + 1) % 6]!.y) / 2,
    });
    const a = mid(0);
    const b = mid(3);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(25.4, 9);
    // Flat sides: top/bottom for flat-top, left/right for pointy-top.
    const flat = type === 'hex-flat' ? [1, 4] : [0, 3];
    for (const i of flat) {
      const p = v[i]!;
      const q = v[(i + 1) % 6]!;
      if (type === 'hex-flat') expect(p.y).toBeCloseTo(q.y, 9);
      else expect(p.x).toBeCloseTo(q.x, 9);
    }
  });

  it('neighbouring cell centres are one cell (`sizeMm`) apart, and cell (0,0) is at the origin', () => {
    const c = hexCenter(g, { q: 0, r: 0 });
    expect(c).toEqual({ x: 1, y: 2 });
    for (const [q, r] of [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ] as const) {
      const n = hexCenter(g, { q, r });
      expect(Math.hypot(n.x - c.x, n.y - c.y)).toBeCloseTo(25.4, 9);
    }
  });

  it('finds the cell under a point (centres and points near them)', () => {
    for (let q = -3; q <= 3; q++) {
      for (let r = -3; r <= 3; r++) {
        const c = hexCenter(g, { q, r });
        expect(hexAt(g, c)).toEqual({ q, r });
        expect(hexAt(g, { x: c.x + 5, y: c.y - 4 })).toEqual({ q, r });
      }
    }
  });

  it('draws every edge exactly once (no darker double lines) and covers the area', () => {
    const segs = hexGridSegments(g, RECT)!;
    const keys = segs.map(key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of segs) expect(len(s)).toBeCloseTo(hexRadius(25.4), 6);
    // Every cell whose centre is in the area has all 6 of its edges drawn.
    const drawn = new Set(keys);
    let checked = 0;
    for (let q = -8; q <= 8; q++) {
      for (let r = -8; r <= 8; r++) {
        const c = hexCenter(g, { q, r });
        if (c.x < RECT.minX || c.x > RECT.maxX || c.y < RECT.minY || c.y > RECT.maxY) continue;
        checked++;
        const v = hexCorners(g, { q, r });
        for (let i = 0; i < 6; i++) {
          expect(drawn.has(key({ a: v[i]!, b: v[(i + 1) % 6]! }))).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('gridless', () => {
  it('draws nothing but keeps its size for distances', () => {
    const g = grid({ type: 'gridless', sizeMm: 25.4 });
    expect(gridSegments(g, RECT)).toEqual([]);
    expect(g.sizeMm).toBe(25.4);
  });
});
