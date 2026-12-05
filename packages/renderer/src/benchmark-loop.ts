/**
 * The benchmark's frame loop (roadmap 1.3/1.5, fix after the M1.5 benchmark).
 *
 * The benchmark measures how fast the PC can draw the benchmark scene, so it
 * must not wait for the display: `requestAnimationFrame` is paced by a
 * display's vsync (whichever one Chromium/Windows picks), so a loop built on
 * it measures the refresh rate, not the PC. Here each frame is drawn (and
 * waited for, see `TableRenderer.drawNowAndWait`) and the next one starts as
 * soon as the browser has had a chance to run its own work (video frames,
 * compositing) — a macrotask hop, never an animation frame.
 *
 * Pure (time and scheduling are injected), so it is unit-tested.
 */
export interface UncappedLoopDeps {
  /** Monotonic clock in ms (`performance.now`). */
  now(): number;
  /** Draws frame `index` (synchronously, including waiting for the GPU). */
  frame(index: number): void;
  /** Lets the browser run pending work, then resolves. Must not wait for an animation frame. */
  yieldToBrowser(): Promise<void>;
}

/** Runs frames back to back for `durationMs`; returns the time of each frame in ms. */
export async function runUncappedLoop(
  durationMs: number,
  deps: UncappedLoopDeps,
): Promise<number[]> {
  const times: number[] = [];
  const end = deps.now() + durationMs;
  let last: number | null = null;
  for (let i = 0; ; i++) {
    const t = deps.now();
    if (last !== null) times.push(t - last);
    last = t;
    if (t >= end) break;
    deps.frame(i);
    await deps.yieldToBrowser();
  }
  return times;
}

/**
 * A macrotask hop through a `MessageChannel`: unlike `setTimeout(0)` it is not
 * clamped to 4 ms after a few nestings, and unlike `requestAnimationFrame` it
 * does not wait for the display.
 */
export function messageChannelYield(): () => Promise<void> {
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return () =>
    new Promise<void>((resolve) => {
      waiting.push(resolve);
      channel.port2.postMessage(null);
    });
}
