import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { summarizeFrameTimes, type FrameSummary } from '@tabletop/renderer/frame-stats';
import type { BenchmarkMeasurement, OutputInfo } from '../shared/api';

/**
 * Benchmark scene (roadmap 1.3): a fixed 4K looping video filling the player
 * output plus a 1-inch grid and fog of war (1.5: revealed rooms and corridors,
 * plus a brush stroke painted live, one point per frame), measured for 60 s.
 * CI has no GPU, so every fps acceptance check uses this on the
 * minimum-target PC (Aurora R8, RTX 2060). No Electron imports.
 */
export const BENCHMARK_DURATION_MS = 60_000;
export const BENCHMARK_WARMUP_MS = 3_000;
/** Roadmap 1.3 acceptance: median ≥ 58 fps. */
export const BENCHMARK_MIN_MEDIAN_FPS = 58;
export const BENCHMARK_VIDEO = 'benchmark-4k.mp4';
/**
 * Since the M1.5 fix: frames are drawn back to back and each is waited for on the GPU, so the
 * fps is the PC's headroom, not the display's refresh rate. Earlier reports (step 1.3, 1.5)
 * timed animation frames, which a display's vsync paces: 238 fps in 1.3 was a 240 Hz monitor.
 */
export const BENCHMARK_PACING =
  'uncapped: own frame loop, each frame waited for on the GPU (not tied to any display refresh)';

export interface SystemInfo {
  appVersion: string;
  electron: string;
  chrome: string;
  os: string;
  cpu: string;
  cpuCores: number;
  ramGb: number;
  gpuDevices: unknown;
  gpuFeatureStatus: unknown;
  display: { name: string; refreshHz: number | null; scaleFactor: number | null } | null;
}

export interface BenchmarkReport {
  kind: 'tabletop-engine-benchmark';
  version: 1;
  startedAt: string;
  finishedAt: string;
  scene: string;
  /** How frames were timed. */
  pacing: string;
  verdict: { fpsMedian: number; requiredMedian: number; passed: boolean; note: string };
  frames: FrameSummary;
  output: BenchmarkMeasurement['output'] & { mode: 'fullscreen' | 'simulation' };
  video: BenchmarkMeasurement['video'];
  fog: BenchmarkMeasurement['fog'];
  rendererGpu: string | null;
  pixiVersion: string;
  system: SystemInfo;
  /** Every frame time in ms, rounded to 0.01, for closer analysis. */
  frameTimesMs: number[];
}

export function buildReport(
  m: BenchmarkMeasurement,
  info: OutputInfo,
  system: SystemInfo,
  startedAt: Date,
  finishedAt: Date,
): BenchmarkReport {
  const frames = summarizeFrameTimes(m.frameTimesMs);
  const passed = frames.fpsMedian >= BENCHMARK_MIN_MEDIAN_FPS;
  const notes: string[] = [];
  if (info.mode === 'simulation') {
    notes.push(
      'Ran in the simulation window, not fullscreen on the table display: not representative.',
    );
  }
  const h = frames.hitches;
  if (h.periodic) {
    notes.push(
      `Regular hitch: ${h.count} slow frames, one every ~${Math.round(h.intervalMs ?? 0)} ms ` +
        `(${h.intervalFrames} frames). Something periodic is stealing frames.`,
    );
  }
  return {
    kind: 'tabletop-engine-benchmark',
    version: 1,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    scene:
      '4K (3840 × 2160) 30 fps H.264 looping video covering the output + 1-inch grid + fog of war ' +
      '(hidden table, revealed rooms and corridors, a 1-inch brush painting one point per frame)',
    pacing: BENCHMARK_PACING,
    verdict: {
      fpsMedian: frames.fpsMedian,
      requiredMedian: BENCHMARK_MIN_MEDIAN_FPS,
      passed,
      note: notes.join(' '),
    },
    frames,
    output: { ...m.output, mode: info.mode },
    video: m.video,
    fog: m.fog,
    rendererGpu: m.gpu,
    pixiVersion: m.pixiVersion,
    system,
    frameTimesMs: m.frameTimesMs.map((t) => Math.round(t * 100) / 100),
  };
}

export function systemBasics(): Pick<SystemInfo, 'os' | 'cpu' | 'cpuCores' | 'ramGb'> {
  const cpus = os.cpus();
  return {
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: cpus[0]?.model.trim() ?? 'unknown',
    cpuCores: cpus.length,
    ramGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
  };
}

/** Writes the report as `benchmark-<date>-<time>.json` in `dir`; returns the path. */
export async function saveReport(dir: string, report: BenchmarkReport): Promise<string> {
  await mkdir(dir, { recursive: true });
  const stamp = report.startedAt.replace(/[:]/g, '-').replace(/\..*$/, '');
  const file = join(dir, `benchmark-${stamp}.json`);
  await writeFile(file, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return file;
}
