import { afterEach, describe, expect, it, vi } from 'vitest';
import { runUncappedLoop } from './benchmark-loop';

describe('runUncappedLoop (benchmark frame loop)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is not tied to the display refresh: a 2 ms frame gives ~500 fps, never a 60 Hz cap', async () => {
    let clock = 0;
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    const times = await runUncappedLoop(1000, {
      now: () => clock,
      frame: () => (clock += 2),
      yieldToBrowser: async () => {
        clock += 0.05;
      },
    });
    expect(raf).not.toHaveBeenCalled();
    expect(times.length).toBeGreaterThan(480);
    for (const t of times) expect(t).toBeCloseTo(2.05, 6);
  });

  it('records what each frame really costs', async () => {
    let clock = 0;
    const cost = [5, 7, 30, 5];
    const times = await runUncappedLoop(60, {
      now: () => clock,
      frame: (i) => (clock += cost[i % cost.length]!),
      yieldToBrowser: () => Promise.resolve(),
    });
    expect(times.slice(0, 4)).toEqual([5, 7, 30, 5]);
  });
});
