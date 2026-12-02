import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultOutputGeometry } from '@tabletop/core';
import {
  CalibrationStore,
  calibrationPath,
  fileIo,
  type CalibrationFileIo,
} from './calibration-store';

function memoryIo(text: string | null = null): CalibrationFileIo & { text: string | null } {
  const io = {
    text,
    read: () => io.text,
    write: (t: string) => void (io.text = t),
  };
  return io;
}

const projector = { name: 'BenQ', widthPx: 1920, heightPx: 1080 };
const tv = { name: 'TV', widthPx: 3840, heightPx: 2160 };
const geometry = (pxPerMm: number) => ({ ...defaultOutputGeometry(), pxPerMm });
let n = 0;
const ids = () => `p${++n}`;

describe('CalibrationStore', () => {
  it('saves a named profile and loads it again (next launch)', () => {
    const io = memoryIo();
    const a = new CalibrationStore(io, ids);
    const saved = a.save({ name: 'Projector', display: projector, geometry: geometry(1.6) });
    const b = new CalibrationStore(io, ids);
    expect(b.list()).toEqual([saved]);
    expect(b.forDisplay(projector)).toEqual(saved);
    expect(b.forDisplay(tv)).toBeNull();
  });

  it('saving under an existing name replaces that profile', () => {
    const s = new CalibrationStore(memoryIo(), ids);
    const first = s.save(
      { name: 'Projector', display: projector, geometry: geometry(1.6) },
      new Date('2026-12-01T00:00:00Z'),
    );
    const second = s.save(
      { name: 'projector', display: projector, geometry: geometry(1.7) },
      new Date('2026-12-02T00:00:00Z'),
    );
    expect(s.list()).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.geometry.pxPerMm).toBe(1.7);
  });

  it('remembers which profile (or none) each display uses', () => {
    const s = new CalibrationStore(memoryIo(), ids);
    const a = s.save({ name: 'A', display: projector, geometry: geometry(1.6) });
    const b = s.save({ name: 'B', display: projector, geometry: geometry(1.8) });
    expect(s.forDisplay(projector)?.id).toBe(b.id); // the last one saved
    s.setForDisplay(projector, a.id);
    expect(s.forDisplay(projector)?.id).toBe(a.id);
    s.setForDisplay(projector, null);
    expect(s.forDisplay(projector)).toBeNull();
    // A profile can be used on another display by choice.
    s.setForDisplay(tv, a.id);
    expect(s.forDisplay(tv)?.id).toBe(a.id);
    expect(() => s.setForDisplay(tv, 'nope')).toThrow();
  });

  it('deleting a profile also forgets it for its displays', () => {
    const s = new CalibrationStore(memoryIo(), ids);
    const a = s.save({ name: 'A', display: projector, geometry: geometry(1.6) });
    s.delete(a.id);
    expect(s.list()).toEqual([]);
    expect(s.forDisplay(projector)).toBeNull();
  });

  it('skips broken entries instead of failing', () => {
    const good = new CalibrationStore(memoryIo(), ids).save({
      name: 'Good',
      display: projector,
      geometry: geometry(1.6),
    });
    const io = memoryIo(
      JSON.stringify({
        version: 1,
        profiles: [good, { name: 'broken' }, { ...good, id: 'x', geometry: { pxPerMm: -1 } }],
        lastUsed: { 'BenQ|1920x1080': good.id, other: 'missing' },
      }),
    );
    const s = new CalibrationStore(io, ids);
    expect(s.list().map((p) => p.name)).toEqual(['Good']);
    expect(new CalibrationStore(memoryIo('not json'), ids).list()).toEqual([]);
  });

  it('rejects invalid geometry', () => {
    const s = new CalibrationStore(memoryIo(), ids);
    expect(() =>
      s.save({ name: 'Bad', display: projector, geometry: { ...geometry(1), pxPerMm: 0 } }),
    ).toThrow();
    expect(s.list()).toEqual([]);
  });

  it('writes calibration.json in the settings folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabletop-cal-'));
    try {
      const file = calibrationPath(dir);
      new CalibrationStore(fileIo(file), ids).save({
        name: 'Projector',
        display: projector,
        geometry: geometry(1.6),
      });
      expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0].name).toBe('Projector');
      expect(new CalibrationStore(fileIo(file), ids).list()).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
