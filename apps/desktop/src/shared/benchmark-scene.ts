import type { Fog, FogOperation } from '@tabletop/core';

/** The benchmark's fog scene (roadmap 1.3/1.5). Pure, shared by the player and the tests. */
type TableSize = { width: number; height: number };

/**
 * Benchmark fog (roadmap 1.3/1.5): the table starts hidden, with rooms
 * revealed as rectangles, circles and polygons and corridors painted with the
 * brush, so fog tiles cover the whole output. Fixed (no randomness) so runs
 * are comparable.
 */
export function benchmarkFog(table: TableSize): Fog {
  const ops: FogOperation[] = [];
  const w = table.width;
  const h = table.height;
  let n = 0;
  const id = () => `bench-fog-${n++}`;
  for (let i = 0; i < 6; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / 6;
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'rect', minMm: { x: x - 40, y: -h / 4 - 30 }, widthMm: 80, heightMm: 60 },
    });
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'circle', centerMm: { x, y: h / 4 }, radiusMm: 35 },
    });
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: {
        kind: 'polygon',
        pointsMm: [
          { x: x - 30, y: -15 },
          { x: x + 30, y: -25 },
          { x: x + 20, y: 25 },
          { x: x - 25, y: 15 },
        ],
      },
    });
  }
  const corridor = (y: number) =>
    Array.from({ length: 60 }, (_, k) => ({
      x: -w / 2 + (w * k) / 59,
      y: y + Math.sin(k / 4) * 12,
    }));
  for (const y of [-h / 4, 0, h / 4]) {
    ops.push({
      id: id(),
      mode: 'reveal',
      shape: { kind: 'stroke', pointsMm: corridor(y), radiusMm: 9 },
    });
  }
  // Some re-fogged spots.
  for (let i = 0; i < 4; i++) {
    ops.push({
      id: id(),
      mode: 'hide',
      shape: { kind: 'circle', centerMm: { x: -w / 3 + (i * w) / 4.5, y: 0 }, radiusMm: 12 },
    });
  }
  return { enabled: true, initial: 'hidden', operations: ops };
}

/**
 * The live brush stroke of the benchmark: one new point per frame, a
 * 1-inch-wide reveal brush wandering over the table, like a DM painting
 * (the most expensive fog work: rasterising + uploading each frame).
 */
export function benchmarkBrush(frame: number, table: TableSize): FogOperation {
  const STROKE_POINTS = 240;
  const stroke = Math.floor(frame / STROKE_POINTS);
  const count = (frame % STROKE_POINTS) + 1;
  const points = Array.from({ length: count }, (_, k) => {
    const t = (k / STROKE_POINTS) * Math.PI * 2;
    return {
      x: Math.sin(t + stroke) * table.width * 0.4,
      y: Math.sin(t * 2 + stroke * 0.7) * table.height * 0.35,
    };
  });
  return {
    id: `bench-brush-${stroke}`,
    mode: stroke % 2 === 0 ? 'reveal' : 'hide',
    shape: { kind: 'stroke', pointsMm: points, radiusMm: 12.7 },
  };
}
