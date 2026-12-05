/**
 * Decides on which animation frames the table is actually drawn. Pure, no
 * Pixi/DOM, so it is unit-tested.
 *
 * Why: Chromium drives `requestAnimationFrame` from one display's vsync, and on
 * Windows with several monitors that is often the *primary* monitor, not the
 * one the window is on. The DM's main PC ran the player output at 238 fps on a
 * 59 Hz screen (M1.3 benchmark) because its main monitor refreshes much faster.
 * So rendering is paced explicitly:
 *
 * - **Capped** at the refresh rate of the display the window is on — never
 *   more frames than that display can show.
 * - **On demand** — nothing is drawn while nothing changes (a still image map
 *   is drawn once, then the GPU stays idle). Animated content (video, GIF)
 *   keeps the loop going at the cap.
 * - **Uncapped** only when asked (the benchmark measures how fast the PC can go).
 */
export interface FramePacerState {
  /** Frames drawn so far (for tests and diagnostics). */
  renders: number;
  maxFps: number | null;
  animating: boolean;
}

/** Used when the display's refresh rate is unknown (Electron reports 0). */
export const DEFAULT_MAX_FPS = 60;

/** Sensible bounds for a reported refresh rate; anything else is treated as unknown. */
export function sanitizeRefreshHz(hz: number | null | undefined): number {
  if (typeof hz !== 'number' || !Number.isFinite(hz) || hz < 1 || hz > 1000) {
    return DEFAULT_MAX_FPS;
  }
  return hz;
}

export class FramePacer {
  #maxFps: number | null;
  #dirty = true;
  #animating = false;
  #paused = false;
  #last: number | null = null;
  #renders = 0;

  /** `maxFps` null = uncapped (benchmark only). */
  constructor(maxFps: number | null = DEFAULT_MAX_FPS) {
    this.#maxFps = maxFps === null ? null : sanitizeRefreshHz(maxFps);
  }

  get maxFps(): number | null {
    return this.#maxFps;
  }

  get renders(): number {
    return this.#renders;
  }

  get state(): FramePacerState {
    return { renders: this.#renders, maxFps: this.#maxFps, animating: this.#animating };
  }

  setMaxFps(maxFps: number | null): void {
    this.#maxFps = maxFps === null ? null : sanitizeRefreshHz(maxFps);
    this.#dirty = true;
  }

  /** Something changed: draw it on the next allowed frame. */
  invalidate(): void {
    this.#dirty = true;
  }

  /** Animated content (video, GIF) is on screen: keep drawing at the cap. */
  setAnimating(on: boolean): void {
    if (on && !this.#animating) this.#dirty = true;
    this.#animating = on;
  }

  /** Paused: draw nothing (e.g. the test pattern covers the output). */
  setPaused(on: boolean): void {
    this.#paused = on;
    if (!on) this.#dirty = true;
  }

  /** A frame drawn outside `shouldRender` (the benchmark's own loop): counted, nothing else. */
  countFrame(): void {
    this.#renders++;
  }

  /**
   * Call once per animation frame with its timestamp (ms). Returns true when
   * this frame should be drawn (and counts it as drawn).
   */
  shouldRender(now: number): boolean {
    if (this.#paused || (!this.#dirty && !this.#animating)) return false;
    if (this.#maxFps !== null && this.#last !== null) {
      const interval = 1000 / this.#maxFps;
      // Tolerance for timestamp jitter, so a frame callback that arrives at the
      // display's own rate (e.g. 59.94 Hz reported as 59) is never skipped.
      const tolerance = Math.max(1, interval * 0.1);
      if (now - this.#last < interval - tolerance) return false;
    }
    this.#last = now;
    this.#dirty = false;
    this.#renders++;
    return true;
  }
}
