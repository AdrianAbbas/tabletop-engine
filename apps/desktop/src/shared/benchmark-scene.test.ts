import { FogRaster } from '@tabletop/core';
import { findHitches } from '@tabletop/renderer/frame-stats';
import { describe, expect, it } from 'vitest';
import { benchmarkBrush, benchmarkFog } from './benchmark-scene';

const TABLE = { width: 508, height: 285.75 };

describe('benchmark scene: per-frame fog work (M1.5 periodic hitch)', () => {
  it('painting the brush costs about the same every frame: no periodic spike', () => {
    const raster = new FogRaster();
    raster.setFog(benchmarkFog(TABLE));
    const rgba = new Uint32Array(256 * 256);
    const times: number[] = [];
    // 15 s of frames at 60 fps (several brush strokes, reveal and hide).
    for (let f = 0; f < 900; f++) {
      const t0 = performance.now();
      const changed = raster.setPreview(benchmarkBrush(f, TABLE));
      // What the fog layer does with each changed tile before uploading it.
      for (const key of changed) {
        const data = raster.tile(key);
        if (!data) continue;
        for (let k = 0; k < data.length; k++) rgba[k] = data[k]! * 0x01010101;
      }
      times.push(performance.now() - t0 + 0.001);
    }
    const steady = times.slice(60); // after the JIT has warmed up
    const sorted = [...steady].sort((a, b) => a - b);
    const p99 = sorted[Math.floor(sorted.length * 0.99)]!;
    console.log(
      `brush frame: median ${sorted[sorted.length >> 1]!.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms`,
    );
    expect(p99).toBeLessThan(5);
    expect(findHitches(steady).periodic).toBe(false);
  });

  it('the brush never creates or destroys fog tiles while painting (no texture allocation)', () => {
    const raster = new FogRaster();
    raster.setFog(benchmarkFog(TABLE));
    const tiles = new Set(raster.tileKeys());
    for (let f = 0; f < 900; f++) {
      for (const key of raster.setPreview(benchmarkBrush(f, TABLE))) {
        expect(tiles.has(key) === (raster.tile(key) !== undefined)).toBe(true);
      }
    }
  });
});
