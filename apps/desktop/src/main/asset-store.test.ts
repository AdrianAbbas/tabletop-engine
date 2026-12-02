import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetStore, assetUrl, parseRange } from './asset-store';

const fx = (name: string) =>
  fileURLToPath(new URL(`../../../../fixtures/maps/${name}`, import.meta.url));

let dir: string;
let store: AssetStore;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'assets-'));
  store = new AssetStore(join(dir, 'session-assets'), { 'bench.mp4': fx('quadrants-h264.mp4') });
  await store.init();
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
  it('imports under a random name; the original name stays with the DM', async () => {
    const a = await store.importFile(fx('quadrants.png'));
    expect(a.asset).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(a.asset).not.toContain('quadrants');
    expect(a).toMatchObject({
      fileName: 'quadrants.png',
      media: 'image',
      codec: null,
      warnings: [],
    });
    expect(readdirSync(store.dir)).toEqual([a.asset]);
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
      expect(readdirSync(store.dir)).toContain(a.asset); // still imported
    }
  });

  it('refuses other file types', async () => {
    const p = join(dir, 'notes.txt');
    writeFileSync(p, 'x');
    await expect(store.importFile(p)).rejects.toThrow(/not a supported map file/);
  });

  it('a new session starts empty', async () => {
    await store.importFile(fx('quadrants.png'));
    await new AssetStore(store.dir).init();
    expect(readdirSync(store.dir)).toEqual([]);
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
    expect(store.serve('tabletop-asset://session/..%2F..%2Fsecret.png', 'GET', null).status).toBe(
      404,
    );
    expect(store.serve('tabletop-asset://session/quadrants.png', 'GET', null).status).toBe(404);
    expect(store.serve('tabletop-asset://elsewhere/x.png', 'GET', null).status).toBe(404);
    expect(store.serve(assetUrl('bench.mp4', 'builtin'), 'GET', null).status).toBe(200);
    expect(store.serve(assetUrl('other.mp4', 'builtin'), 'GET', null).status).toBe(404);
  });
});
