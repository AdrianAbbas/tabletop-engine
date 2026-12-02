import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  invertMat3,
  isUsableQuad,
  quadToQuad,
  rectQuad,
  unitSquareToQuad,
  warpMeshError,
  warpMeshVertices,
  type Quad,
} from './homography';
import {
  cornersPx,
  defaultOutputGeometry,
  IDENTITY_CORNERS,
  isIdentityWarp,
  matchesDisplay,
  moveCorner,
  OutputCalibrationSchema,
  OutputGeometrySchema,
  outputToTable,
  pxPerMmFromSquare,
  squareSizePx,
  tableAreaMm,
  tableToFlat,
  tableToOutput,
  uncalibratedPxPerMm,
  warpMatrix,
  type OutputGeometry,
} from './output';

const OUT = { widthPx: 1920, heightPx: 1080 };
/** A projector looking at the table from an angle: the far edge comes out narrower. */
const KEYSTONED: OutputGeometry['corners'] = [
  { x: 0.06, y: 0.03 },
  { x: 0.95, y: 0.0 },
  { x: 1.0, y: 0.98 },
  { x: 0.0, y: 1.0 },
];
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe('homography', () => {
  const quad: Quad = [
    { x: 10, y: 20 },
    { x: 300, y: 5 },
    { x: 320, y: 260 },
    { x: -4, y: 240 },
  ];

  it('maps the unit square corners onto the quad', () => {
    const m = unitSquareToQuad(quad);
    const unit = rectQuad(1, 1);
    unit.forEach((p, i) => {
      const q = applyHomography(m, p);
      expect(q.x).toBeCloseTo(quad[i]!.x, 9);
      expect(q.y).toBeCloseTo(quad[i]!.y, 9);
    });
  });

  it('maps any quad onto any other, and inverts', () => {
    const from = rectQuad(1920, 1080);
    const m = quadToQuad(from, quad);
    from.forEach((p, i) => expect(dist(applyHomography(m, p), quad[i]!)).toBeLessThan(1e-7));
    const inv = invertMat3(m);
    for (const p of [
      { x: 5, y: 7 },
      { x: 1000, y: 500 },
      { x: 1919, y: 1079 },
    ]) {
      expect(dist(applyHomography(inv, applyHomography(m, p)), p)).toBeLessThan(1e-7);
    }
  });

  it('keeps straight lines straight', () => {
    const m = quadToQuad(rectQuad(1920, 1080), quad);
    const a = applyHomography(m, { x: 100, y: 100 });
    const b = applyHomography(m, { x: 1800, y: 900 });
    for (let t = 0.1; t < 1; t += 0.1) {
      const p = applyHomography(m, { x: 100 + 1700 * t, y: 100 + 800 * t });
      const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      expect(Math.abs(cross) / dist(a, b)).toBeLessThan(1e-6);
    }
  });

  it('a parallelogram gives an affine map', () => {
    const m = unitSquareToQuad([
      { x: 0, y: 0 },
      { x: 2, y: 1 },
      { x: 3, y: 4 },
      { x: 1, y: 3 },
    ]);
    expect(m[6]).toBe(0);
    expect(m[7]).toBe(0);
  });

  it('rejects twisted, folded or degenerate corners', () => {
    expect(isUsableQuad(rectQuad(10, 10))).toBe(true);
    expect(isUsableQuad(quad)).toBe(true);
    const twisted: Quad = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(isUsableQuad(twisted)).toBe(false);
    const concave: Quad = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 10 },
    ];
    expect(isUsableQuad(concave)).toBe(false);
    const mirrored = rectQuad(10, 10).reverse() as Quad;
    expect(isUsableQuad(mirrored)).toBe(false);
  });

  it('the 64 × 36 render mesh stays within 0.1 px of the exact warp for a strong keystone', () => {
    const m = warpMatrix({ ...defaultOutputGeometry(), corners: KEYSTONED }, OUT);
    expect(warpMeshError(m, 1920, 1080, 64, 36)).toBeLessThan(0.1);
    // A much coarser mesh would not be good enough (shows the test can fail).
    expect(warpMeshError(m, 1920, 1080, 2, 1)).toBeGreaterThan(1);
    const v = warpMeshVertices(m, 1920, 1080, 64, 36);
    expect(v.length).toBe(65 * 37 * 2);
    expect(v[0]).toBeCloseTo(0.06 * 1920, 3);
    expect(v[1]).toBeCloseTo(0.03 * 1080, 3);
  });
});

describe('output calibration', () => {
  it('the ruler step: a square matching 6 in at 576 px gives 96 px per inch', () => {
    const pxPerMm = pxPerMmFromSquare(576, 6 * 25.4);
    expect(pxPerMm * 25.4).toBeCloseTo(96, 9);
    expect(squareSizePx(6 * 25.4, pxPerMm)).toBeCloseTo(576, 9);
    expect(() => pxPerMmFromSquare(0, 10)).toThrow();
  });

  it('uncalibrated = 96 px per inch times the Windows scale', () => {
    expect(uncalibratedPxPerMm(1) * 25.4).toBeCloseTo(96, 9);
    expect(uncalibratedPxPerMm(1.5) * 25.4).toBeCloseTo(144, 9);
    expect(isIdentityWarp(defaultOutputGeometry())).toBe(true);
  });

  it('12 squares of 1 inch measure 12 inches on the output (no warp)', () => {
    // E.g. a projector whose image is 1920 px across 1.2 m: 1.6 px/mm.
    const g = { ...defaultOutputGeometry(), pxPerMm: 1.6 };
    const a = tableToOutput(g, OUT, { x: 0, y: 0 });
    const b = tableToOutput(g, OUT, { x: 12 * 25.4, y: 0 });
    expect((b.x - a.x) / g.pxPerMm).toBeCloseTo(304.8, 9);
    expect(a).toEqual({ x: 960, y: 540 });
  });

  it('the table area follows the scale and rotation', () => {
    const g = { ...defaultOutputGeometry(), pxPerMm: 2 };
    expect(tableAreaMm(g, OUT)).toEqual({ width: 960, height: 540 });
    expect(tableAreaMm({ ...g, rotationDeg: 90 }, OUT)).toEqual({ width: 540, height: 960 });
  });

  it('rotation turns the table about the output centre (clockwise)', () => {
    const g: OutputGeometry = { ...defaultOutputGeometry(), pxPerMm: 1, rotationDeg: 90 };
    const p = tableToFlat(g, OUT, { x: 100, y: 0 });
    expect(p.x).toBeCloseTo(960, 9);
    expect(p.y).toBeCloseTo(640, 9);
    const h = tableToOutput({ ...g, rotationDeg: 180 }, OUT, { x: 100, y: 0 });
    expect(h.x).toBeCloseTo(860, 9);
  });

  it('mirror (rear projection) flips left-right after everything else', () => {
    const g = { ...defaultOutputGeometry(), pxPerMm: 1 };
    const normal = tableToOutput(g, OUT, { x: 100, y: 30 });
    const mirrored = tableToOutput({ ...g, mirror: true }, OUT, { x: 100, y: 30 });
    expect(mirrored.x).toBeCloseTo(1920 - normal.x, 9);
    expect(mirrored.y).toBeCloseTo(normal.y, 9);
  });

  it('the warp puts the output corners on the dragged corners, and inverts exactly', () => {
    const g: OutputGeometry = { ...defaultOutputGeometry(), pxPerMm: 1.5, corners: KEYSTONED };
    const area = tableAreaMm(g, OUT);
    const tl = tableToOutput(g, OUT, { x: -area.width / 2, y: -area.height / 2 });
    const br = tableToOutput(g, OUT, { x: area.width / 2, y: area.height / 2 });
    expect(dist(tl, cornersPx(g, OUT)[0])).toBeLessThan(1e-6);
    expect(dist(br, cornersPx(g, OUT)[2])).toBeLessThan(1e-6);
    for (const mirror of [false, true]) {
      for (const rotationDeg of [0, 90, 180, 270] as const) {
        const gg = { ...g, mirror, rotationDeg };
        for (const p of [
          { x: 0, y: 0 },
          { x: 120.5, y: -80 },
          { x: -300, y: 200 },
        ]) {
          expect(dist(outputToTable(gg, OUT, tableToOutput(gg, OUT, p)), p)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('a warp can make a keystoned (trapezoid) projection square again', () => {
    // Model of a tilted projector: it shows output pixel p at table point K(p).
    // Calibrating means choosing corners so that K(warp(flat)) is a plain scale.
    const projector = quadToQuad(rectQuad(1920, 1080), [
      { x: -560, y: -300 },
      { x: 560, y: -300 },
      { x: 520, y: 330 },
      { x: -520, y: 330 },
    ]);
    // Where should the output's corners go so that a 1000 × 562.5 mm rectangle appears?
    const toOutput = invertMat3(projector);
    const target = rectQuad(1000, 562.5).map((p) => ({ x: p.x - 500, y: p.y - 281.25 }));
    const corners = target.map((p) => {
      const o = applyHomography(toOutput, p);
      return { x: o.x / 1920, y: o.y / 1080 };
    }) as OutputGeometry['corners'];
    const g: OutputGeometry = {
      ...defaultOutputGeometry(),
      pxPerMm: 1920 / 1000,
      corners,
    };
    expect(OutputGeometrySchema.safeParse(g).success).toBe(true);
    // Now 12 one-inch squares on the table measure 12 inches, anywhere and in any direction.
    for (const start of [
      { x: -400, y: -200 },
      { x: 0, y: 0 },
      { x: 100, y: 150 },
    ]) {
      const onTable = (p: { x: number; y: number }) =>
        applyHomography(projector, tableToOutput(g, OUT, p));
      const a = onTable(start);
      const b = onTable({ x: start.x + 304.8, y: start.y });
      const c = onTable({ x: start.x, y: start.y + 101.6 });
      expect(Math.abs(dist(a, b) - 304.8)).toBeLessThan(0.01);
      expect(Math.abs(dist(a, c) - 101.6)).toBeLessThan(0.01);
    }
  });

  it('moves a corner by device pixels (arrow keys)', () => {
    const g = moveCorner(defaultOutputGeometry(), OUT, 2, -19.2, 10.8);
    expect(g.corners[2].x).toBeCloseTo(0.99, 9);
    expect(g.corners[2].y).toBeCloseTo(1.01, 9);
    expect(g.corners[0]).toEqual(IDENTITY_CORNERS[0]);
  });

  it('validates saved profiles', () => {
    const profile = {
      version: 1,
      id: 'p1',
      name: 'Projector',
      display: { name: 'BenQ', widthPx: 1920, heightPx: 1080 },
      geometry: { ...defaultOutputGeometry(), pxPerMm: 1.6 },
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    };
    expect(OutputCalibrationSchema.safeParse(profile).success).toBe(true);
    const twisted = {
      ...profile,
      geometry: {
        ...profile.geometry,
        corners: [
          IDENTITY_CORNERS[0],
          IDENTITY_CORNERS[2],
          IDENTITY_CORNERS[1],
          IDENTITY_CORNERS[3],
        ],
      },
    };
    expect(OutputCalibrationSchema.safeParse(twisted).success).toBe(false);
    expect(
      OutputCalibrationSchema.safeParse({
        ...profile,
        geometry: { ...profile.geometry, pxPerMm: 0 },
      }).success,
    ).toBe(false);
    expect(matchesDisplay(profile.display, { name: 'BenQ', widthPx: 1920, heightPx: 1080 })).toBe(
      true,
    );
    expect(matchesDisplay(profile.display, { name: 'BenQ', widthPx: 1280, heightPx: 720 })).toBe(
      false,
    );
  });
});
