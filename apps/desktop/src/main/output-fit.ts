import type { MeasuredOutput } from '../shared/api';
import { coversDisplay, displayPixelSize, type DisplayGeometry } from '../shared/output-size';

/**
 * Keeps the fullscreen player window's drawable area exactly the size of its
 * display (M1.2 physical check: on Windows the window came out 1934 × 1087 on
 * a 1920 × 1080 screen — Windows' invisible 7 px resize borders on the left,
 * right and bottom were counted into the window).
 *
 * The window is created without a resize frame (see `player-window-options.ts`),
 * which removes the cause. This module is the safety net: the player page
 * reports the canvas size it actually got, and if it doesn't match the
 * display, the window is fitted again, then (if that didn't help) placed
 * by hand with the measured error subtracted. Pure logic, unit-tested.
 */

export type FitAction =
  /** Size matches: nothing to do. */
  | { kind: 'ok' }
  /** Leave and re-enter fullscreen on the display. */
  | { kind: 'refit' }
  /**
   * Cover the display without OS fullscreen, shrinking the window by this many
   * device pixels (the total error measured so far) to cancel any frame the OS adds.
   */
  | { kind: 'cover'; shrinkPx: { dx: number; dy: number } }
  /** Out of attempts: leave it and show the mismatch in red. */
  | { kind: 'give-up' };

/** Refit once, cover once at exact size, then up to two compensated covers. */
export const MAX_FIT_ATTEMPTS = 4;

export function isValidMeasurement(m: unknown): m is MeasuredOutput {
  if (typeof m !== 'object' || m === null) return false;
  const { widthPx, heightPx, devicePixelRatio } = m as Record<string, unknown>;
  const okInt = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 100_000;
  return (
    okInt(widthPx) &&
    okInt(heightPx) &&
    typeof devicePixelRatio === 'number' &&
    Number.isFinite(devicePixelRatio) &&
    devicePixelRatio > 0 &&
    devicePixelRatio < 16
  );
}

/** Tracks fit attempts for one window on one display. */
export class OutputFitter {
  #attempts = 0;
  #shrink = { dx: 0, dy: 0 };

  get attempts(): number {
    return this.#attempts;
  }

  /** Start over (new window, or the display's resolution/scale changed). */
  reset(): void {
    this.#attempts = 0;
    this.#shrink = { dx: 0, dy: 0 };
  }

  decide(display: DisplayGeometry, measured: { widthPx: number; heightPx: number }): FitAction {
    if (coversDisplay(display, measured)) return { kind: 'ok' };
    const expected = displayPixelSize(display);
    if (this.#attempts >= MAX_FIT_ATTEMPTS) return { kind: 'give-up' };
    this.#attempts++;
    if (this.#attempts === 1) return { kind: 'refit' };
    // First cover: exact display bounds. The error measured in fullscreen
    // mode says nothing about cover mode, so only compensate from then on.
    if (this.#attempts === 2) return { kind: 'cover', shrinkPx: { dx: 0, dy: 0 } };
    this.#shrink = {
      dx: this.#shrink.dx + (measured.widthPx - expected.widthPx),
      dy: this.#shrink.dy + (measured.heightPx - expected.heightPx),
    };
    return { kind: 'cover', shrinkPx: { ...this.#shrink } };
  }
}
