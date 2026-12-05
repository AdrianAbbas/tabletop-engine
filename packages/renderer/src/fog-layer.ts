import { BufferImageSource, Container, Mesh, MeshGeometry, Texture } from 'pixi.js';
import {
  FOG_TILE_MM,
  FOG_TILE_PX,
  FogRaster,
  parseFogTileKey,
  type Fog,
  type FogOperation,
  type FogTileKey,
} from '@tabletop/core';

/** How fog looks: the player sees it opaque, the DM semi-transparent (roadmap 1.5). */
export interface FogStyle {
  color: number;
  /** 0–1. 1 = nothing of the map shows through fully fogged areas. */
  alpha: number;
}

export const PLAYER_FOG_STYLE: FogStyle = { color: 0x000000, alpha: 1 };
export const DM_FOG_STYLE: FogStyle = { color: 0x1b2440, alpha: 0.6 };

export interface FogBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const QUAD_UVS = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
const QUAD_INDICES = new Uint32Array([0, 1, 2, 0, 2, 3]);

/** A textured quad in table-mm. Its corners are given exactly (see FogLayer). */
function quad(texture: Texture): Mesh<MeshGeometry> {
  const geometry = new MeshGeometry({
    positions: new Float32Array(8),
    uvs: QUAD_UVS,
    indices: QUAD_INDICES,
  });
  // Always batched: every fog quad goes through the same vertex maths (see below).
  geometry.batchMode = 'batch';
  return new Mesh({ geometry, texture, roundPixels: false });
}

function setQuad(m: Mesh<MeshGeometry>, x0: number, y0: number, x1: number, y1: number): void {
  m.geometry.positions = new Float32Array([x0, y0, x1, y0, x1, y1, x0, y1]);
}

interface TileNode {
  mesh: Mesh<MeshGeometry>;
  source: BufferImageSource;
  texture: Texture;
  rgba: Uint8Array;
}

/**
 * The fog of war layer (ARCHITECTURE §3.3 layer 9), in table-mm inside the
 * world container so the output warp bends it together with the map.
 *
 * Pixels come from `FogRaster` (`packages/core`). Each raster tile is a quad
 * with its own texture; everywhere else (untouched fog) is covered by plain
 * quads. **No seams, ever** (the player must never see the map through a
 * crack): every quad's corners are multiples of `FOG_TILE_MM`, so
 * neighbouring quads share exactly the same corner numbers, and every quad is
 * batched, so all corners go through the same CPU transform. Identical
 * inputs give identical screen positions, and the GPU's rasterisation rules
 * cover each pixel of a shared edge exactly once.
 */
export class FogLayer {
  readonly container = new Container({ label: 'fog' });
  readonly #raster = new FogRaster();
  readonly #tiles = new Map<FogTileKey, TileNode>();
  readonly #solids: Mesh<MeshGeometry>[] = [];
  readonly #solidLayer = new Container({ label: 'fog-solid' });
  readonly #tileLayer = new Container({ label: 'fog-tiles' });
  readonly #solidTexture: Texture;
  #enabled = false;
  #visible: FogBounds | null = null;
  #layoutKey = '';

  constructor(style: FogStyle) {
    const white = new Uint8Array([255, 255, 255, 255]);
    this.#solidTexture = new Texture({
      source: new BufferImageSource({
        resource: white,
        width: 1,
        height: 1,
        format: 'rgba8unorm',
        alphaMode: 'premultiplied-alpha',
      }),
    });
    this.container.addChild(this.#solidLayer, this.#tileLayer);
    this.setStyle(style);
    this.container.visible = false;
  }

  /** Raster tiles that exist (for tests and diagnostics). */
  get tileCount(): number {
    return this.#tiles.size;
  }

  /** Fog value (0 clear – 255 fogged) at a table-mm point, preview included. */
  valueAt(p: { x: number; y: number }): number {
    return this.#raster.valueAt(p);
  }

  setStyle(style: FogStyle): void {
    this.container.tint = style.color;
    this.container.alpha = style.alpha;
  }

  /** The fog to show (null or disabled = no fog). */
  setFog(fog: Fog | null): void {
    this.#enabled = fog?.enabled ?? false;
    this.container.visible = this.#enabled;
    if (!fog) return;
    this.#apply(this.#raster.setFog(fog));
  }

  /** An operation the DM is still drawing, shown on top (null = none). */
  setPreview(op: FogOperation | null): void {
    this.#apply(this.#raster.setPreview(op));
  }

  /** The table-mm area on screen: fog is laid out to cover it (and a margin). */
  setVisibleBounds(b: FogBounds): void {
    this.#visible = b;
    this.#layout();
  }

  #apply(changed: Set<FogTileKey>): void {
    let added = false;
    for (const key of changed) {
      const data = this.#raster.tile(key);
      let node = this.#tiles.get(key);
      if (!data) {
        if (node) {
          node.mesh.destroy();
          node.texture.destroy(true);
          this.#tiles.delete(key);
          added = true;
        }
        continue;
      }
      if (!node) {
        const rgba = new Uint8Array(FOG_TILE_PX * FOG_TILE_PX * 4);
        const source = new BufferImageSource({
          resource: rgba,
          width: FOG_TILE_PX,
          height: FOG_TILE_PX,
          format: 'rgba8unorm',
          alphaMode: 'premultiplied-alpha',
        });
        const texture = new Texture({ source });
        const mesh = quad(texture);
        const { tx, ty } = parseFogTileKey(key);
        setQuad(
          mesh,
          tx * FOG_TILE_MM,
          ty * FOG_TILE_MM,
          (tx + 1) * FOG_TILE_MM,
          (ty + 1) * FOG_TILE_MM,
        );
        node = { mesh, source, texture, rgba };
        this.#tiles.set(key, node);
        this.#tileLayer.addChild(mesh);
        added = true;
      }
      // Premultiplied white with alpha = fog density; the layer's tint colours it.
      const out = new Uint32Array(node.rgba.buffer);
      for (let k = 0; k < data.length; k++) {
        const v = data[k]!;
        out[k] = ((v << 24) | (v << 16) | (v << 8) | v) >>> 0;
      }
      node.source.update();
    }
    if (added) this.#layoutKey = '';
    this.#layout();
  }

  /**
   * Covers the visible area: raster tiles where they exist, plain quads for
   * untouched fog (only when the initial state is "hidden").
   */
  #layout(): void {
    const v = this.#visible;
    if (!v) return;
    const T = FOG_TILE_MM;
    // One tile of margin around the screen, so no outer edge is ever on screen.
    const cx0 = Math.floor(v.minX / T) - 1;
    const cy0 = Math.floor(v.minY / T) - 1;
    const cx1 = Math.floor(v.maxX / T) + 1;
    const cy1 = Math.floor(v.maxY / T) + 1;
    const hidden = this.#raster.outsideValue > 0;
    const key = `${cx0},${cy0},${cx1},${cy1},${hidden}`;
    if (key === this.#layoutKey) return;
    this.#layoutKey = key;

    const rects: [number, number, number, number][] = [];
    // Bounding box of the raster tiles, in tile indices.
    let px0 = Infinity;
    let py0 = Infinity;
    let px1 = -Infinity;
    let py1 = -Infinity;
    for (const k of this.#tiles.keys()) {
      const { tx, ty } = parseFogTileKey(k);
      px0 = Math.min(px0, tx);
      py0 = Math.min(py0, ty);
      px1 = Math.max(px1, tx);
      py1 = Math.max(py1, ty);
    }
    for (const [k, node] of this.#tiles) {
      const { tx, ty } = parseFogTileKey(k);
      node.mesh.visible = tx >= cx0 && tx <= cx1 && ty >= cy0 && ty <= cy1;
    }
    if (hidden) {
      const ix0 = Math.max(cx0, px0);
      const iy0 = Math.max(cy0, py0);
      const ix1 = Math.min(cx1, px1);
      const iy1 = Math.min(cy1, py1);
      if (ix0 > ix1 || iy0 > iy1) {
        rects.push([cx0, cy0, cx1 + 1, cy1 + 1]);
      } else {
        // Strips around the part of the screen that has raster tiles…
        if (iy0 > cy0) rects.push([cx0, cy0, cx1 + 1, iy0]);
        if (iy1 < cy1) rects.push([cx0, iy1 + 1, cx1 + 1, cy1 + 1]);
        if (ix0 > cx0) rects.push([cx0, iy0, ix0, iy1 + 1]);
        if (ix1 < cx1) rects.push([ix1 + 1, iy0, cx1 + 1, iy1 + 1]);
        // …and single cells inside it where there is no tile.
        for (let ty = iy0; ty <= iy1; ty++) {
          for (let tx = ix0; tx <= ix1; tx++) {
            if (!this.#tiles.has(`${tx},${ty}`)) rects.push([tx, ty, tx + 1, ty + 1]);
          }
        }
      }
    }
    while (this.#solids.length < rects.length) {
      const m = quad(this.#solidTexture);
      this.#solids.push(m);
      this.#solidLayer.addChild(m);
    }
    this.#solids.forEach((m, i) => {
      const r = rects[i];
      m.visible = r !== undefined;
      if (r) setQuad(m, r[0] * T, r[1] * T, r[2] * T, r[3] * T);
    });
  }

  destroy(): void {
    for (const n of this.#tiles.values()) n.texture.destroy(true);
    this.#tiles.clear();
    this.container.destroy({ children: true });
    this.#solidTexture.destroy(true);
  }
}
