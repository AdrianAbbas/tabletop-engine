import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_FPS, FramePacer, sanitizeRefreshHz } from './frame-pacer';

/** Feeds `seconds` of animation-frame callbacks at `rafHz`; returns how many frames were drawn. */
function run(p: FramePacer, rafHz: number, seconds: number, start = 0): number {
  const before = p.renders;
  const frames = Math.round(rafHz * seconds);
  for (let i = 1; i <= frames; i++) p.shouldRender(start + (i * 1000) / rafHz);
  return p.renders - before;
}

describe('FramePacer', () => {
  it('caps a fast frame clock (240 Hz main monitor) at the player display rate (59 Hz)', () => {
    // The M1.3 benchmark case: 238 fps on a 59 Hz projector.
    const p = new FramePacer(59);
    p.setAnimating(true);
    const drawn = run(p, 240, 10);
    expect(drawn / 10).toBeLessThanOrEqual(60.5);
    expect(drawn / 10).toBeGreaterThanOrEqual(57);
  });

  it('caps a 144 Hz frame clock at or below 60 fps', () => {
    const p = new FramePacer(60);
    p.setAnimating(true);
    const fps = run(p, 144, 10) / 10;
    expect(fps).toBeLessThanOrEqual(60.5);
    expect(fps).toBeGreaterThan(40);
  });

  it('never skips frames when the frame clock is the display itself (59.94 Hz reported as 59)', () => {
    const p = new FramePacer(59);
    p.setAnimating(true);
    expect(run(p, 59.94, 10)).toBe(Math.round(59.94 * 10));
  });

  it('draws nothing while nothing changes (still image), once per change', () => {
    const p = new FramePacer(60);
    expect(run(p, 60, 1)).toBe(1); // first frame
    expect(run(p, 60, 2, 1000)).toBe(0);
    p.invalidate();
    p.invalidate();
    expect(run(p, 60, 1, 3000)).toBe(1);
  });

  it('keeps drawing at the cap while something animates, stops when it ends', () => {
    const p = new FramePacer(30);
    p.setAnimating(true);
    const fps = run(p, 120, 2) / 2;
    expect(fps).toBeGreaterThanOrEqual(29);
    expect(fps).toBeLessThanOrEqual(30.5);
    p.setAnimating(false);
    expect(run(p, 120, 1, 2000)).toBe(0);
  });

  it('is uncapped only when asked (benchmark)', () => {
    const p = new FramePacer(59);
    p.setAnimating(true);
    p.setMaxFps(null);
    expect(p.maxFps).toBeNull();
    expect(run(p, 240, 1)).toBe(240);
    p.setMaxFps(59);
    expect(run(p, 240, 1, 1000)).toBeLessThanOrEqual(61);
  });

  it('draws nothing while paused, and redraws once resumed', () => {
    const p = new FramePacer(60);
    p.setAnimating(true);
    p.setPaused(true);
    expect(run(p, 60, 1)).toBe(0);
    p.setPaused(false);
    p.setAnimating(false);
    expect(run(p, 60, 1, 1000)).toBe(1);
  });

  it('treats an unknown or silly refresh rate as 60 Hz', () => {
    expect(sanitizeRefreshHz(0)).toBe(DEFAULT_MAX_FPS);
    expect(sanitizeRefreshHz(undefined)).toBe(DEFAULT_MAX_FPS);
    expect(sanitizeRefreshHz(Number.NaN)).toBe(DEFAULT_MAX_FPS);
    expect(sanitizeRefreshHz(100_000)).toBe(DEFAULT_MAX_FPS);
    expect(sanitizeRefreshHz(144)).toBe(144);
    expect(new FramePacer(0).maxFps).toBe(DEFAULT_MAX_FPS);
  });
});
