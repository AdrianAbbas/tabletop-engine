import { describe, expect, it } from 'vitest';
import { percentile, summarizeFrameTimes } from './frame-stats';

describe('frame stats', () => {
  it('percentile uses nearest rank', () => {
    const s = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(s, 50)).toBe(5);
    expect(percentile(s, 99)).toBe(10);
    expect(percentile(s, 0)).toBe(1);
  });

  it('a steady 60 fps run', () => {
    const r = summarizeFrameTimes(Array(3600).fill(1000 / 60));
    expect(r.frames).toBe(3600);
    expect(r.fpsMedian).toBeCloseTo(60, 1);
    expect(r.fps1Low).toBeCloseTo(60, 1);
    expect(r.durationMs).toBeCloseTo(60_000, 0);
    expect(r.slowFrames).toBe(0);
  });

  it('stutters show up in the lows, not the median', () => {
    const times = [...Array(990).fill(1000 / 60), ...Array(10).fill(100)];
    const r = summarizeFrameTimes(times);
    expect(r.fpsMedian).toBeCloseTo(60, 1);
    expect(r.fps1Low).toBeCloseTo(60, 1);
    expect(r.frameTimeMs.max).toBe(100);
    expect(r.slowFrames).toBe(10);
    const worse = summarizeFrameTimes([...Array(980).fill(1000 / 60), ...Array(20).fill(50)]);
    expect(worse.fps1Low).toBe(20);
  });

  it('ignores invalid samples', () => {
    expect(summarizeFrameTimes([NaN, -1, 0, 20]).frames).toBe(1);
  });
});
