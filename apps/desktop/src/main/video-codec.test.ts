import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { detectVideoCodec } from './video-codec';

const fx = (name: string) =>
  fileURLToPath(new URL(`../../../../fixtures/maps/${name}`, import.meta.url));

describe('detectVideoCodec', () => {
  it.each([
    ['quadrants-av1.mp4', 'av1'],
    ['quadrants-av1.webm', 'av1'],
    ['quadrants-h264.mp4', 'h264'],
    ['quadrants-vp9.webm', 'vp9'],
  ])('%s → %s', async (file, codec) => {
    expect(await detectVideoCodec(fx(file))).toBe(codec);
  });

  it('finds moov after mdat (no "faststart")', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'codec-'));
    try {
      const box = (type: string, body: Buffer) => {
        const h = Buffer.alloc(8);
        h.writeUInt32BE(8 + body.length, 0);
        h.write(type, 4, 'latin1');
        return Buffer.concat([h, body]);
      };
      const entry = Buffer.alloc(16);
      entry.writeUInt32BE(16, 0);
      entry.write('av01', 4, 'latin1');
      const stsd = box('stsd', Buffer.concat([Buffer.alloc(8), entry]));
      const moov = box('moov', box('trak', box('mdia', box('minf', box('stbl', stsd)))));
      const file = Buffer.concat([
        box('ftyp', Buffer.from('isom\0\0\0\0', 'latin1')),
        box('mdat', Buffer.alloc(5000)),
        moov,
      ]);
      const p = join(dir, 'late-moov.mp4');
      writeFileSync(p, file);
      expect(await detectVideoCodec(p)).toBe('av1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('not a video → unknown', async () => {
    expect(await detectVideoCodec(fx('quadrants.png'))).toBe('unknown');
  });
});
