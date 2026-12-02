import { describe, expect, it } from 'vitest';
import { createDefaultGrid, type Grid } from '../schema/grid';
import { makeMap } from '../test-fixtures';
import { mapPxPerSquare, mapSquaresWide, sizeMapByPxPerSquare, sizeMapInSquares } from './map-size';

const inchGrid: Grid = createDefaultGrid(); // square, 25.4 mm, origin (0, 0)

describe('map size in grid squares', () => {
  // A 30 × 20 square battle map at 70 px per square (2100 × 1400 px), imported at some other size.
  const map = makeMap('m', {
    widthMm: 500,
    heightMm: 333.33,
    centerMm: { x: 3, y: -2 },
    sourceWidthPx: 2100,
    sourceHeightPx: 1400,
  });

  it('30 squares wide on a 1-inch grid = 30 inches; each map square is 1 inch', () => {
    const p = sizeMapInSquares(map, inchGrid, 30);
    expect(p.widthMm).toBeCloseTo(762, 9);
    expect(p.heightMm).toBeCloseTo(508, 9); // 20 squares, from the file's aspect ratio
    const sized = { ...map, ...p };
    expect(mapSquaresWide(sized, inchGrid)).toBeCloseTo(30, 9);
    expect(mapPxPerSquare(sized, inchGrid)).toBeCloseTo(70, 9);
  });

  it("lines the map's squares up with the grid (top-left on a grid corner)", () => {
    const p = sizeMapInSquares(map, inchGrid, 30);
    const left = p.centerMm!.x - p.widthMm! / 2;
    const top = p.centerMm!.y - p.heightMm! / 2;
    expect(left / 25.4).toBeCloseTo(Math.round(left / 25.4), 9);
    expect(top / 25.4).toBeCloseTo(Math.round(top / 25.4), 9);
    // Moved by less than half a square.
    expect(Math.abs(p.centerMm!.x - map.centerMm.x)).toBeLessThanOrEqual(12.7);
    expect(Math.abs(p.centerMm!.y - map.centerMm.y)).toBeLessThanOrEqual(12.7);
  });

  it('respects the grid origin and cell size', () => {
    const g: Grid = { ...inchGrid, sizeMm: 20, originMm: { x: 7, y: 3 } };
    const p = sizeMapInSquares(map, g, 11);
    expect(p.widthMm).toBeCloseTo(220, 9);
    const left = p.centerMm!.x - p.widthMm! / 2;
    expect((left - 7) / 20).toBeCloseTo(Math.round((left - 7) / 20), 9);
  });

  it('by pixels per square: 70 px squares in a 2100 px file = 30 squares', () => {
    const p = sizeMapByPxPerSquare(map, inchGrid, 70);
    expect(p.widthMm).toBeCloseTo(762, 9);
    expect(() =>
      sizeMapByPxPerSquare({ ...map, sourceWidthPx: undefined }, inchGrid, 70),
    ).toThrow();
    expect(() => sizeMapByPxPerSquare(map, inchGrid, 0)).toThrow();
  });

  it('hex and gridless scenes keep the map centred where it was', () => {
    for (const type of ['hex-flat', 'gridless'] as const) {
      const p = sizeMapInSquares(map, { ...inchGrid, type }, 30);
      expect(p.centerMm).toEqual(map.centerMm);
      expect(p.widthMm).toBeCloseTo(762, 9);
    }
  });

  it('without the file size, keeps the current aspect ratio', () => {
    const plain = makeMap('p', { widthMm: 200, heightMm: 100 });
    const p = sizeMapInSquares(plain, inchGrid, 10);
    expect(p.heightMm).toBeCloseTo(127, 9);
    expect(mapPxPerSquare(plain, inchGrid)).toBeNull();
    expect(() => sizeMapInSquares(plain, inchGrid, 0)).toThrow();
  });
});
