import { defaultOutputGeometry } from '@tabletop/core';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BenchmarkMeasurement } from '../shared/api';
import { buildReport, saveReport, type SystemInfo } from './benchmark';

const system: SystemInfo = {
  appVersion: '0.0.1',
  electron: '45',
  chrome: '140',
  os: 'Windows_NT 10.0.22631 (x64)',
  cpu: 'Intel i7-9700',
  cpuCores: 8,
  ramGb: 16,
  gpuDevices: [],
  gpuFeatureStatus: {},
  display: { name: 'BenQ', refreshHz: 60, scaleFactor: 1 },
};
const measurement = (frameMs: number): BenchmarkMeasurement => ({
  ok: true,
  frameTimesMs: Array(600).fill(frameMs),
  video: {
    widthPx: 3840,
    heightPx: 2160,
    loops: 1,
    maxLoopGapMs: 34,
    frameMs: 33.3,
    droppedFrames: 0,
    totalFrames: 300,
  },
  fog: { operations: 25, tiles: 40, brushPointsPainted: 3600 },
  output: { cssWidth: 1920, cssHeight: 1080, devicePixelRatio: 1, widthPx: 1920, heightPx: 1080 },
  gpu: 'ANGLE (NVIDIA GeForce RTX 2060)',
  pixiVersion: '8.23.0',
});
const fs = {
  mode: 'fullscreen' as const,
  displayName: 'BenQ',
  widthPx: 1920,
  heightPx: 1080,
  dipWidth: 1920,
  dipHeight: 1080,
  scaleFactor: 1,
  testPattern: false,
  tableMm: { width: 508, height: 285.75 },
  refreshHz: 60,
  geometry: defaultOutputGeometry(),
  calibrationName: null,
  overlay: null,
};

describe('benchmark report', () => {
  it('passes at 60 fps and fails at 50 fps median', () => {
    const t = new Date('2026-12-02T10:00:00Z');
    expect(buildReport(measurement(1000 / 60), fs, system, t, t).verdict.passed).toBe(true);
    const slow = buildReport(measurement(20), fs, system, t, t);
    expect(slow.verdict).toMatchObject({ fpsMedian: 50, passed: false, requiredMedian: 58 });
  });

  it('flags runs in the simulation window', () => {
    const t = new Date();
    const r = buildReport(
      measurement(16),
      { mode: 'simulation', testPattern: false, tableMm: fs.tableMm, refreshHz: 60 },
      system,
      t,
      t,
    );
    expect(r.verdict.note).toMatch(/simulation window/);
  });

  it('saves a JSON file the DM can send', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bench-'));
    try {
      const t = new Date('2026-12-02T10:00:00.123Z');
      const file = await saveReport(dir, buildReport(measurement(16.7), fs, system, t, t));
      expect(file).toMatch(/benchmark-2026-12-02T10-00-00\.json$/);
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      expect(saved.kind).toBe('tabletop-engine-benchmark');
      expect(saved.frames.frames).toBe(600);
      expect(saved.system.cpu).toBe('Intel i7-9700');
      expect(saved.frameTimesMs).toHaveLength(600);
      // Roadmap 1.3/1.5: the benchmark scene includes fog, painted live.
      expect(saved.scene).toMatch(/fog of war/);
      expect(saved.fog).toEqual({ operations: 25, tiles: 40, brushPointsPainted: 3600 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('benchmark report: periodic hitch (M1.5)', () => {
  it('flags a regular hitch and says it is uncapped', () => {
    const times: number[] = [];
    for (let s = 0; s < 60; s++) times.push(...Array(59).fill(16.7), 33.3);
    const m = { ...measurement(16.7), frameTimesMs: times };
    const r = buildReport(m, fs, system, new Date(0), new Date(60_000));
    expect(r.frames.hitches.periodic).toBe(true);
    expect(r.verdict.note).toMatch(
      /Regular hitch: 60 slow frames, one every ~1019 ms \(60 frames\)/,
    );
    expect(r.pacing).toMatch(/^uncapped/);
    const smooth = buildReport(measurement(4), fs, system, new Date(0), new Date(1));
    expect(smooth.frames.hitches.periodic).toBe(false);
    expect(smooth.verdict.note).not.toMatch(/hitch/);
  });
});
