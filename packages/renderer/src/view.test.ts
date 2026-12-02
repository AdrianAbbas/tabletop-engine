import { describe, expect, it } from 'vitest';
import {
  containSize,
  coverSize,
  DEFAULT_VIEW,
  fitRect,
  panBy,
  rotateBy,
  screenToWorld,
  UNCALIBRATED_PX_PER_MM,
  worldToScreen,
  zoomAt,
  type View,
} from './view';

const screen = { width: 800, height: 600 };
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('view maths', () => {
  it('uncalibrated scale is 96 px per inch', () => {
    expect(UNCALIBRATED_PX_PER_MM * 25.4).toBeCloseTo(96, 9);
  });

  it('world ↔ screen round-trips at any rotation', () => {
    for (const rotationDeg of [0, 30, 90, 180, 271]) {
      const v: View = { centerMm: { x: 10, y: -20 }, pxPerMm: 2.5, rotationDeg };
      const p = { x: 37, y: 12 };
      close(screenToWorld(v, screen, worldToScreen(v, screen, p)), p);
    }
  });

  it('the view centre is the screen centre; 90° turns +x into +y', () => {
    const v: View = { centerMm: { x: 5, y: 5 }, pxPerMm: 2, rotationDeg: 90 };
    close(worldToScreen(v, screen, { x: 5, y: 5 }), { x: 400, y: 300 });
    close(worldToScreen(v, screen, { x: 15, y: 5 }), { x: 400, y: 320 });
  });

  it('panning moves content with the pointer, also when rotated', () => {
    const v = rotateBy({ ...DEFAULT_VIEW, pxPerMm: 2 }, 90);
    const p = { x: 3, y: 4 };
    const before = worldToScreen(v, screen, p);
    const after = worldToScreen(panBy(v, 25, -10), screen, p);
    close(after, { x: before.x + 25, y: before.y - 10 });
  });

  it('zooming keeps the point under the cursor fixed', () => {
    const v = rotateBy({ ...DEFAULT_VIEW, centerMm: { x: 7, y: 9 } }, 45);
    const cursor = { x: 100, y: 450 };
    const under = screenToWorld(v, screen, cursor);
    const z = zoomAt(v, screen, cursor, 1.7);
    expect(z.pxPerMm).toBeCloseTo(v.pxPerMm * 1.7, 9);
    close(screenToWorld(z, screen, cursor), under);
  });

  it('rotation wraps to 0–360', () => {
    expect(rotateBy(DEFAULT_VIEW, -90).rotationDeg).toBe(270);
    expect(rotateBy({ ...DEFAULT_VIEW, rotationDeg: 350 }, 20).rotationDeg).toBe(10);
  });

  it('fitRect shows the whole rectangle, also rotated', () => {
    const rect = { center: { x: 0, y: 0 }, width: 400, height: 200 };
    const v = fitRect(rect, screen, 0, 0);
    expect(v.pxPerMm).toBeCloseTo(2, 9);
    const r = fitRect(rect, screen, 90, 0);
    expect(r.pxPerMm).toBeCloseTo(1.5, 9);
  });

  it('contain and cover keep the aspect ratio', () => {
    expect(containSize({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toEqual({
      width: 500,
      height: 250,
    });
    expect(coverSize({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toEqual({
      width: 1000,
      height: 500,
    });
  });
});
