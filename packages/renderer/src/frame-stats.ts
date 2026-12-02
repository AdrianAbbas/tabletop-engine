/** Frame-time statistics for the benchmark. Pure. */
export interface FrameSummary {
  frames: number;
  durationMs: number;
  /** Average frames per second over the whole run. */
  fpsAverage: number;
  /** Median of the per-frame fps (1000 / frame time). */
  fpsMedian: number;
  /** "1 % low": the fps that 99 % of frames beat. */
  fps1Low: number;
  fps5Low: number;
  frameTimeMs: { p50: number; p95: number; p99: number; max: number };
  /** Frames that took more than 1.5 × the median frame time. */
  slowFrames: number;
}

/** Nearest-rank percentile of an ascending array (p in 0–100). */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeFrameTimes(frameTimesMs: readonly number[]): FrameSummary {
  const times = frameTimesMs.filter((t) => Number.isFinite(t) && t > 0);
  const sorted = [...times].sort((a, b) => a - b);
  const total = times.reduce((a, b) => a + b, 0);
  const p50 = percentile(sorted, 50);
  return {
    frames: times.length,
    durationMs: round2(total),
    fpsAverage: round2(times.length ? (times.length * 1000) / total : 0),
    fpsMedian: round2(1000 / p50),
    fps1Low: round2(1000 / percentile(sorted, 99)),
    fps5Low: round2(1000 / percentile(sorted, 95)),
    frameTimeMs: {
      p50: round2(p50),
      p95: round2(percentile(sorted, 95)),
      p99: round2(percentile(sorted, 99)),
      max: round2(sorted.at(-1) ?? NaN),
    },
    slowFrames: times.filter((t) => t > p50 * 1.5).length,
  };
}
