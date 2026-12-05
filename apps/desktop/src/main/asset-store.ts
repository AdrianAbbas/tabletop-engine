import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isMapFile, mapMediaOf, extensionOf } from '@tabletop/renderer/media';
import { AV1_WARNING, detectVideoCodec, type VideoCodec } from './video-codec';

/**
 * Map files (roadmap 1.3, campaign assets since 1.6). An imported file is
 * copied into the open campaign's `assets/` folder, named by its content
 * (SHA-256 + extension), so the campaign keeps working when the original is
 * moved or deleted, and the same file imported twice is stored once. The
 * name is what the scene (and the player payload) carries: it reveals
 * nothing about the DM's file name, and a hidden map's file can't be guessed.
 *
 * Served to both windows as `tabletop-asset://campaign/<name>` (and the
 * bundled benchmark video as `tabletop-asset://builtin/<name>`), with HTTP
 * range support so videos can seek and loop. No Electron imports.
 */
export const ASSET_SCHEME = 'tabletop-asset';

/** A campaign asset's file name: content hash + map extension. */
export const ASSET_NAME = /^[0-9a-f]{64}\.(png|jpe?g|webp|gif|mp4|webm)$/;

export interface ImportedAsset {
  /** Name inside the campaign's assets folder (goes into the scene's `map.asset`). */
  asset: string;
  /** The original file name, for the DM (map name). */
  fileName: string;
  media: 'image' | 'video';
  codec: VideoCodec | null;
  warnings: string[];
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export function assetUrl(asset: string, host: 'campaign' | 'builtin' = 'campaign'): string {
  return `${ASSET_SCHEME}://${host}/${encodeURIComponent(asset)}`;
}

/**
 * Copies `source` into `assetsDir` as `<sha256>.<ext>` (hashing while
 * copying; the copy is flushed and renamed into place, so a crash never leaves
 * a half file under a real name). Returns the name.
 */
export async function copyIntoAssets(source: string, assetsDir: string): Promise<string> {
  const ext = extensionOf(basename(source));
  await mkdir(assetsDir, { recursive: true });
  const tmp = join(assetsDir, `.tmp-${randomUUID()}`);
  const hash = createHash('sha256');
  try {
    const out = createWriteStream(tmp, { flush: true });
    await pipeline(
      createReadStream(source),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          yield chunk;
        }
      },
      out,
    );
    const name = `${hash.digest('hex')}.${ext}`;
    const target = join(assetsDir, name);
    const existing = await stat(target).catch(() => null);
    if (existing && existing.size === (await stat(tmp)).size) {
      await rm(tmp, { force: true }); // already there (same content)
    } else {
      await rename(tmp, target);
    }
    return name;
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

export class AssetStore {
  /** The open campaign's assets folder (null = no campaign open). */
  #campaignAssets: string | null = null;

  constructor(
    /** Read-only files shipped with the app (benchmark video), by name. */
    readonly builtins: Record<string, string> = {},
  ) {}

  get campaignAssetsDir(): string | null {
    return this.#campaignAssets;
  }

  /** Called when a campaign is opened (or closed: null). */
  setCampaignAssetsDir(dir: string | null): void {
    this.#campaignAssets = dir;
  }

  async importFile(source: string): Promise<ImportedAsset> {
    const fileName = basename(source);
    if (!isMapFile(fileName)) {
      throw new Error(`${fileName}: not a supported map file (PNG, JPEG, WebP, GIF, MP4, WebM)`);
    }
    const dir = this.#campaignAssets;
    if (!dir) throw new Error('open a campaign first');
    const asset = await copyIntoAssets(source, dir);
    const media = mapMediaOf(fileName)!;
    const warnings: string[] = [];
    let codec: VideoCodec | null = null;
    if (media === 'video') {
      codec = await detectVideoCodec(join(dir, asset));
      if (codec === 'av1') warnings.push(AV1_WARNING);
    }
    return { asset, fileName, media, codec, warnings };
  }

  /** Absolute path of a campaign or built-in asset, or null if the name isn't one. */
  resolve(host: string, name: string): string | null {
    if (host === 'campaign') {
      return this.#campaignAssets && ASSET_NAME.test(name)
        ? join(this.#campaignAssets, name)
        : null;
    }
    if (host === 'builtin') return Object.hasOwn(this.builtins, name) ? this.builtins[name]! : null;
    return null;
  }

  /** Handles a `tabletop-asset://` request (GET/HEAD, with Range). */
  serve(url: string, method: string, rangeHeader: string | null): Response {
    let host: string;
    let name: string;
    try {
      const u = new URL(url);
      host = u.hostname;
      name = decodeURIComponent(u.pathname.replace(/^\//, ''));
    } catch {
      return new Response('bad url', { status: 400 });
    }
    const path = this.resolve(host, name);
    if (!path) return new Response('not found', { status: 404 });
    let size: number;
    try {
      size = statSync(path).size;
    } catch {
      return new Response('not found', { status: 404 });
    }
    const headers: Record<string, string> = {
      'Content-Type': MIME[extensionOf(name)] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    };
    const range = parseRange(rangeHeader, size);
    if (range === 'invalid') {
      return new Response(null, {
        status: 416,
        headers: { ...headers, 'Content-Range': `bytes */${size}` },
      });
    }
    const [start, end] = range ?? [0, size - 1];
    const length = size === 0 ? 0 : end - start + 1;
    headers['Content-Length'] = String(length);
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const status = range ? 206 : 200;
    if (method === 'HEAD' || length === 0) return new Response(null, { status, headers });
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream;
    return new Response(body, { status, headers });
  }
}

/**
 * Parses a single `bytes=` range. Returns null for "no range" (send the whole
 * file), 'invalid' for an unsatisfiable range, else inclusive [start, end].
 */
export function parseRange(
  header: string | null,
  size: number,
): [number, number] | null | 'invalid' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null; // multi-range or junk: whole file
  if (size === 0) return 'invalid';
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return [start, end];
}
