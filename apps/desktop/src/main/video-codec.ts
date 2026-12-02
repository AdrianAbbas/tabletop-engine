import { open, type FileHandle } from 'node:fs/promises';

/**
 * Finds the video codec of an MP4/MOV or WebM/Matroska file without decoding
 * it, so importing an AV1 map can warn (the minimum-target RTX 2060 has no
 * AV1 hardware decode; CLAUDE.md). No Electron imports; unit-tested on fixtures.
 */
export type VideoCodec = 'av1' | 'h264' | 'hevc' | 'vp9' | 'vp8' | 'other' | 'unknown';

const MP4_SAMPLE_ENTRIES: Record<string, VideoCodec> = {
  av01: 'av1',
  avc1: 'h264',
  avc3: 'h264',
  hvc1: 'hevc',
  hev1: 'hevc',
  vp09: 'vp9',
  vp08: 'vp8',
};

/** Boxes we descend into on the way to `stsd` (moov/trak/mdia/minf/stbl). */
const MP4_CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

async function read(fh: FileHandle, pos: number, len: number): Promise<Buffer> {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return buf.subarray(0, bytesRead);
}

async function mp4Codec(
  fh: FileHandle,
  start: number,
  end: number,
  depth = 0,
): Promise<VideoCodec | null> {
  let pos = start;
  while (pos + 8 <= end && depth < 8) {
    const head = await read(fh, pos, 16);
    if (head.length < 8) break;
    let size = head.readUInt32BE(0);
    const type = head.toString('latin1', 4, 8);
    let headerLen = 8;
    if (size === 1) {
      if (head.length < 16) break;
      size = Number(head.readBigUInt64BE(8));
      headerLen = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerLen) break;
    if (MP4_CONTAINERS.has(type)) {
      const found = await mp4Codec(fh, pos + headerLen, pos + size, depth + 1);
      if (found) return found;
    } else if (type === 'stsd') {
      // full box (4) + entry count (4), then sample entries: size (4) + format (4).
      const body = await read(fh, pos + headerLen + 8, 8);
      if (body.length === 8) {
        const format = body.toString('latin1', 4, 8);
        return MP4_SAMPLE_ENTRIES[format] ?? 'other';
      }
    }
    pos += size;
  }
  return null;
}

const MKV_CODEC_IDS: [string, VideoCodec][] = [
  ['V_AV1', 'av1'],
  ['V_VP9', 'vp9'],
  ['V_VP8', 'vp8'],
  ['V_MPEG4/ISO/AVC', 'h264'],
  ['V_MPEGH/ISO/HEVC', 'hevc'],
];

/** WebM/Matroska: the CodecID element (0x86) holds e.g. "V_AV1". Track info sits near the start. */
async function webmCodec(fh: FileHandle): Promise<VideoCodec | null> {
  const head = await read(fh, 0, 1024 * 1024);
  for (let i = 0; i < head.length - 2; i++) {
    if (head[i] !== 0x86) continue;
    const sizeByte = head[i + 1]!;
    if ((sizeByte & 0x80) === 0) continue; // only 1-byte sizes are used for codec ids
    const len = sizeByte & 0x7f;
    const id = head.toString('latin1', i + 2, i + 2 + len);
    if (!id.startsWith('V_')) continue;
    const hit = MKV_CODEC_IDS.find(([k]) => id === k || id.startsWith(`${k}/`));
    return hit ? hit[1] : 'other';
  }
  return null;
}

export async function detectVideoCodec(path: string): Promise<VideoCodec> {
  const fh = await open(path, 'r');
  try {
    const { size } = await fh.stat();
    const magic = await read(fh, 0, 12);
    if (magic.length >= 4 && magic.readUInt32BE(0) === 0x1a45dfa3) {
      return (await webmCodec(fh)) ?? 'unknown';
    }
    if (magic.length >= 8 && magic.toString('latin1', 4, 8) === 'ftyp') {
      return (await mp4Codec(fh, 0, size)) ?? 'unknown';
    }
    return 'unknown';
  } finally {
    await fh.close();
  }
}

export const AV1_WARNING =
  'This video map uses the AV1 codec. The table PC (Alienware Aurora R8, RTX 2060) has no AV1 ' +
  'hardware decoding, so it may stutter there. It was imported anyway. For smooth playback, ' +
  're-encode it to H.264 (.mp4) or VP9 (.webm), e.g. with HandBrake.';
