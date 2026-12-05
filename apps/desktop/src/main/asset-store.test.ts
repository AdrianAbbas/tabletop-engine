import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetStore, assetUrl, parseRange } from './asset-store';

const fx = (name: string) =>
  fileURLToPath(new URL(`../../../../fixtures/maps/${name}`, import.meta.url));

let dir: string;
let assetsDir: string;
let store: AssetStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'assets-'));
  assetsDir = join(dir, 'My campaign', 'assets');
  store = new AssetStore({ 'bench.mp4': fx('quadrants-h264.mp4') });
  store.setCampaignAssetsDir(assetsDir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('parseRange', () => {
  it.each([
    [null, 100, null],
    ['bytes=0-9', 100, [0, 9]],
    ['bytes=90-', 100, [90, 99]],
    ['bytes=-10', 100, [90, 99]],
    ['bytes=50-500', 100, [50, 99]],
    ['bytes=100-', 100, 'invalid'],
    ['bytes=5-2', 100, 'invalid'],
    ['bytes=0-1,5-6', 100, null],
  ] as const)('%s of %i → %j', (h, size, want) => {
    expect(parseRange(h, size)).toEqual(want);
  });
});

describe('AssetStore', () => {
  it('copies into the campaign as <sha256>.<ext>; the original name stays with the DM', async () => {
    const a = await store.importFile(fx('quadrants.png'));
    const sha = createHash('sha256')
      .update(readFileSync(fx('quadrants.png')))
      .digest('hex');
    expect(a.asset).toBe(`${sha}.png`);
    expect(a.asset).not.toContain('quadrants');
    expect(a).toMatchObject({
      fileName: 'quadrants.png',
      media: 'image',
      codec: null,
      warnings: [],
    });
    expect(readdirSync(assetsDir)).toEqual([a.asset]);
  });

  it('GIFs are image maps; videos get their codec checked', async () => {
    expect((await store.importFile(fx('quadrants.gif'))).media).toBe('image');
    const h264 = await store.importFile(fx('quadrants-h264.mp4'));
    expect(h264).toMatchObject({ media: 'video', codec: 'h264', warnings: [] });
  });

  it('AV1 videos import with a warning that suggests H.264 or VP9', async () => {
    for (const f of ['quadrants-av1.mp4', 'quadrants-av1.webm']) {
      const a = await store.importFile(fx(f));
      expect(a.codec).toBe('av1');
      expect(a.warnings).toHaveLength(1);
      expect(a.warnings[0]).toMatch(/AV1/);
      expect(a.warnings[0]).toMatch(/RTX 2060/);
      expect(a.warnings[0]).toMatch(/H\.264.*VP9/);
      expect(readdirSync(assetsDir)).toContain(a.asset); // still imported
    }
  });

  it('refuses other file types', async () => {
    const p = join(dir, 'notes.txt');
    writeFileSync(p, 'x');
    await expect(store.importFile(p)).rejects.toThrow(/not a supported map file/);
  });

  it('the same file imported twice is stored once; the copy survives the original being deleted', async () => {
    const src = join(dir, 'my map.png');
    copyFileSync(fx('quadrants.png'), src);
    const a = await store.importFile(src);
    const b = await store.importFile(src);
    expect(b.asset).toBe(a.asset);
    expect(readdirSync(assetsDir)).toEqual([a.asset]);
    rmSync(src);
    expect(store.serve(assetUrl(a.asset), 'GET', null).status).toBe(200);
  });

  it('needs an open campaign', async () => {
    store.setCampaignAssetsDir(null);
    await expect(store.importFile(fx('quadrants.png'))).rejects.toThrow(/open a campaign/);
  });

  it('serves whole files and byte ranges with CORS', async () => {
    const a = await store.importFile(fx('quadrants-h264.mp4'));
    const whole = store.serve(assetUrl(a.asset), 'GET', null);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(whole.headers.get('access-control-allow-origin')).toBe('*');
    const all = Buffer.from(await whole.arrayBuffer());
    const part = store.serve(assetUrl(a.asset), 'GET', 'bytes=10-19');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 10-19/${all.length}`);
    expect(Buffer.from(await part.arrayBuffer())).toEqual(all.subarray(10, 20));
    expect(store.serve(assetUrl(a.asset), 'GET', `bytes=${all.length}-`).status).toBe(416);
  });

  it('serves nothing outside the store', () => {
    expect(store.serve('tabletop-asset://campaign/..%2F..%2Fsecret.png', 'GET', null).status).toBe(
      404,
    );
    expect(store.serve('tabletop-asset://campaign/quadrants.png', 'GET', null).status).toBe(404);
    expect(store.serve(`tabletop-asset://session/${'a'.repeat(64)}.png`, 'GET', null).status).toBe(
      404,
    );
    expect(store.serve('tabletop-asset://elsewhere/x.png', 'GET', null).status).toBe(404);
    expect(store.serve(assetUrl('bench.mp4', 'builtin'), 'GET', null).status).toBe(200);
    expect(store.serve(assetUrl('other.mp4', 'builtin'), 'GET', null).status).toBe(404);
  });
});
