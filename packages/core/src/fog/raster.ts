import type { Fog, FogInitial, FogOperation, FogShape } from '../schema/fog';
import type { Vec2 } from '../schema/common';

/**
 * Manual fog of war as a raster (roadmap 1.5).
 *
 * The fog model is a list of reveal/hide operations in table-mm
 * (`schema/fog.ts`). This turns it into pixels, deterministically: the same
 * fog always gives byte-identical pixels on any machine (only +, −, ×, ÷ and
 * √ are used, which IEEE 754 rounds exactly), so a saved and reloaded scene
 * shows exactly the same fog, and the player's raster built from published
 * fog matches the DM's.
 *
 * The table plane is unbounded, so the raster is sparse: square tiles of
 * `FOG_TILE_PX` × `FOG_TILE_PX` pixels, `FOG_PX_MM` mm per pixel, created only
 * where an operation touched. Anywhere else the fog is in its initial state.
 * Tile (tx, ty) covers table-mm [tx·T, (tx+1)·T) × [ty·T, (ty+1)·T), with
 * T = `FOG_TILE_MM`; pixel (i, j) of it is centred on
 * (tx·T + (i + ½)·FOG_PX_MM, ty·T + (j + ½)·FOG_PX_MM).
 *
 * A pixel value is the fog density: 255 = fully fogged, 0 = revealed.
 * Shape edges are anti-aliased over one pixel. Within one operation the
 * coverage is the maximum over its parts (a brush stroke crossing itself is
 * not denser where it overlaps), then blended once:
 *   hide:   v += round((255 − v) · c / 255)
 *   reveal: v −= round(v · c / 255)
 */
export const FOG_PX_MM = 0.5;
export const FOG_TILE_PX = 256;
export const FOG_TILE_MM = FOG_TILE_PX * FOG_PX_MM;
export const FOG_OPAQUE = 255;

/** A tile's key: `"tx,ty"`. */
export type FogTileKey = string;

export function fogTileKey(tx: number, ty: number): FogTileKey {
  return `${tx},${ty}`;
}

export function parseFogTileKey(key: FogTileKey): { tx: number; ty: number } {
  const [a, b] = key.split(',');
  return { tx: Number(a), ty: Number(b) };
}

/** Fog value of a pixel nothing has touched. */
export function initialFogValue(initial: FogInitial): number {
  return initial === 'hidden' ? FOG_OPAQUE : 0;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The table-mm area an operation can change (incl. its anti-aliased edge). */
export function fogShapeBounds(shape: FogShape): Bounds {
  const pad = FOG_PX_MM;
  switch (shape.kind) {
    case 'rect':
      return {
        minX: shape.minMm.x - pad,
        minY: shape.minMm.y - pad,
        maxX: shape.minMm.x + shape.widthMm + pad,
        maxY: shape.minMm.y + shape.heightMm + pad,
      };
    case 'circle': {
      const r = shape.radiusMm + pad;
      return {
        minX: shape.centerMm.x - r,
        minY: shape.centerMm.y - r,
        maxX: shape.centerMm.x + r,
        maxY: shape.centerMm.y + r,
      };
    }
    case 'polygon':
    case 'stroke': {
      const r = (shape.kind === 'stroke' ? shape.radiusMm : 0) + pad;
      return pointBounds(shape.pointsMm, r);
    }
  }
}

function pointBounds(points: Vec2[], pad: number): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Keys of the tiles a table-mm rectangle touches. */
function tilesInBounds(b: Bounds, out: Set<FogTileKey>): void {
  const tx0 = Math.floor(b.minX / FOG_TILE_MM);
  const ty0 = Math.floor(b.minY / FOG_TILE_MM);
  const tx1 = Math.floor(b.maxX / FOG_TILE_MM);
  const ty1 = Math.floor(b.maxY / FOG_TILE_MM);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) out.add(fogTileKey(tx, ty));
  }
}

/** A pixel rectangle inside one tile: [i0, i1) × [j0, j1). */
interface PixelRect {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
}

/** The pixels of tile (tx, ty) whose centres can be inside `b`; null if none. */
function pixelRect(b: Bounds, tx: number, ty: number): PixelRect | null {
  const ox = tx * FOG_TILE_MM;
  const oy = ty * FOG_TILE_MM;
  const i0 = Math.max(0, Math.floor((b.minX - ox) / FOG_PX_MM));
  const j0 = Math.max(0, Math.floor((b.minY - oy) / FOG_PX_MM));
  const i1 = Math.min(FOG_TILE_PX, Math.ceil((b.maxX - ox) / FOG_PX_MM));
  const j1 = Math.min(FOG_TILE_PX, Math.ceil((b.maxY - oy) / FOG_PX_MM));
  return i0 < i1 && j0 < j1 ? { i0, j0, i1, j1 } : null;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Coverage 0–1 → 0–255. */
function q(c: number): number {
  return Math.round(clamp01(c) * 255);
}

/**
 * Writes `max(cov, coverage of shape)` into `cov` (one tile, 0–255) for the
 * pixels of the tile the shape can touch. For a stroke, `fromSegment` skips
 * its first segments (used to extend a stroke that is still being painted).
 * Returns the pixel rectangle written, or null.
 */
function coverShape(
  shape: FogShape,
  tx: number,
  ty: number,
  cov: Uint8Array,
  fromSegment = 0,
): PixelRect | null {
  const ox = tx * FOG_TILE_MM;
  const oy = ty * FOG_TILE_MM;
  const s = FOG_PX_MM;
  switch (shape.kind) {
    case 'rect': {
      const r = pixelRect(fogShapeBounds(shape), tx, ty);
      if (!r) return null;
      const x0 = shape.minMm.x;
      const y0 = shape.minMm.y;
      const x1 = x0 + shape.widthMm;
      const y1 = y0 + shape.heightMm;
      for (let j = r.j0; j < r.j1; j++) {
        const py0 = oy + j * s;
        const cy = clamp01((Math.min(py0 + s, y1) - Math.max(py0, y0)) / s);
        if (cy === 0) continue;
        const row = j * FOG_TILE_PX;
        for (let i = r.i0; i < r.i1; i++) {
          const px0 = ox + i * s;
          const cx = clamp01((Math.min(px0 + s, x1) - Math.max(px0, x0)) / s);
          const c = q(cx * cy);
          if (c > cov[row + i]!) cov[row + i] = c;
        }
      }
      return r;
    }
    case 'circle':
      return coverStroke([shape.centerMm], shape.radiusMm, tx, ty, cov, 0);
    case 'stroke':
      return coverStroke(shape.pointsMm, shape.radiusMm, tx, ty, cov, fromSegment);
    case 'polygon':
      return coverPolygon(shape.pointsMm, tx, ty, cov);
  }
}

/** A round brush of `radius` along a polyline (one point = a disc). */
function coverStroke(
  points: Vec2[],
  radius: number,
  tx: number,
  ty: number,
  cov: Uint8Array,
  fromSegment: number,
): PixelRect | null {
  const ox = tx * FOG_TILE_MM;
  const oy = ty * FOG_TILE_MM;
  const s = FOG_PX_MM;
  const pad = radius + s;
  let written: PixelRect | null = null;
  const n = points.length;
  const segments = Math.max(1, n - 1);
  for (let k = fromSegment; k < segments; k++) {
    const a = points[k]!;
    const b = points[Math.min(k + 1, n - 1)]!;
    const r = pixelRect(
      {
        minX: Math.min(a.x, b.x) - pad,
        minY: Math.min(a.y, b.y) - pad,
        maxX: Math.max(a.x, b.x) + pad,
        maxY: Math.max(a.y, b.y) + pad,
      },
      tx,
      ty,
    );
    if (!r) continue;
    written = union(written, r);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    for (let j = r.j0; j < r.j1; j++) {
      const py = oy + (j + 0.5) * s;
      const row = j * FOG_TILE_PX;
      for (let i = r.i0; i < r.i1; i++) {
        const px = ox + (i + 0.5) * s;
        let ex = px - a.x;
        let ey = py - a.y;
        if (len2 > 0) {
          let t = (ex * dx + ey * dy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          ex = px - (a.x + t * dx);
          ey = py - (a.y + t * dy);
        }
        const d = Math.sqrt(ex * ex + ey * ey);
        const c = q((radius - d) / s + 0.5);
        if (c > cov[row + i]!) cov[row + i] = c;
      }
    }
  }
  return written;
}

/** A filled polygon (even–odd rule), edges anti-aliased by their distance. */
function coverPolygon(points: Vec2[], tx: number, ty: number, cov: Uint8Array): PixelRect | null {
  const r = pixelRect(pointBounds(points, FOG_PX_MM), tx, ty);
  if (!r) return null;
  const ox = tx * FOG_TILE_MM;
  const oy = ty * FOG_TILE_MM;
  const s = FOG_PX_MM;
  const n = points.length;
  for (let j = r.j0; j < r.j1; j++) {
    const py = oy + (j + 0.5) * s;
    const row = j * FOG_TILE_PX;
    for (let i = r.i0; i < r.i1; i++) {
      const px = ox + (i + 0.5) * s;
      let inside = false;
      let best = Infinity;
      for (let k = 0, m = n - 1; k < n; m = k++) {
        const a = points[m]!;
        const b = points[k]!;
        if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
          inside = !inside;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy;
        let ex = px - a.x;
        let ey = py - a.y;
        if (len2 > 0) {
          let t = (ex * dx + ey * dy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          ex = px - (a.x + t * dx);
          ey = py - (a.y + t * dy);
        }
        const d2 = ex * ex + ey * ey;
        if (d2 < best) best = d2;
      }
      const d = Math.sqrt(best);
      const c = q((inside ? d : -d) / s + 0.5);
      if (c > cov[row + i]!) cov[row + i] = c;
    }
  }
  return r;
}

function union(a: PixelRect | null, b: PixelRect): PixelRect {
  if (!a) return { ...b };
  return {
    i0: Math.min(a.i0, b.i0),
    j0: Math.min(a.j0, b.j0),
    i1: Math.max(a.i1, b.i1),
    j1: Math.max(a.j1, b.j1),
  };
}

/** `dst = blend(src, cov)` over rectangle `r` (src and dst may be the same array). */
function blend(
  mode: FogOperation['mode'],
  src: Uint8Array,
  cov: Uint8Array,
  dst: Uint8Array,
  r: PixelRect,
) {
  for (let j = r.j0; j < r.j1; j++) {
    const row = j * FOG_TILE_PX;
    for (let i = r.i0; i < r.i1; i++) {
      const k = row + i;
      const c = cov[k]!;
      const v = src[k]!;
      if (c === 0) dst[k] = v;
      else if (mode === 'hide') dst[k] = v + Math.round(((FOG_OPAQUE - v) * c) / FOG_OPAQUE);
      else dst[k] = v - Math.round((v * c) / FOG_OPAQUE);
    }
  }
}

function clearRect(a: Uint8Array, r: PixelRect): void {
  for (let j = r.j0; j < r.j1; j++) a.fill(0, j * FOG_TILE_PX + r.i0, j * FOG_TILE_PX + r.i1);
}

const TILE_SIZE = FOG_TILE_PX * FOG_TILE_PX;

/** Applies one operation to one tile's pixels in place. `scratch` is a tile-sized buffer. */
function applyToTile(
  op: FogOperation,
  tx: number,
  ty: number,
  data: Uint8Array,
  scratch: Uint8Array,
) {
  const r = pixelRect(fogShapeBounds(op.shape), tx, ty);
  if (!r) return;
  clearRect(scratch, r);
  const written = coverShape(op.shape, tx, ty, scratch);
  if (written) blend(op.mode, data, scratch, data, written);
}

interface Cached {
  op: FogOperation;
  json: string;
  bounds: Bounds;
}

/**
 * The fog raster of one scene. `setFog()` brings it up to date with a fog
 * state and returns the tiles whose pixels may have changed; only those need
 * to be redrawn or re-uploaded. Appending operations (the common case: the
 * DM painted something) only rasterises the new ones; anything else (undo,
 * a removed operation) rebuilds just the tiles the changed operations touch,
 * replaying every operation clipped to each tile. The result is always
 * byte-identical to building the same fog from scratch (tested).
 *
 * `setPreview()` shows an operation that is not part of the fog yet (a brush
 * stroke while the DM is still painting it) on top, without changing the
 * base raster. Extending a stroke only rasterises its new segments.
 */
export class FogRaster {
  #initial: FogInitial = 'hidden';
  #ops: Cached[] = [];
  readonly #tiles = new Map<FogTileKey, Uint8Array>();
  readonly #scratch = new Uint8Array(TILE_SIZE);
  /** The previewed operation and (strokes) how many of its points are rasterised. */
  #preview: { op: FogOperation; points: number } | null = null;
  /** Preview tiles: coverage of the preview op and the blended result. */
  readonly #previewTiles = new Map<FogTileKey, { cov: Uint8Array; out: Uint8Array }>();
  #hasFog = false;

  get initial(): FogInitial {
    return this.#initial;
  }

  /** Value of every pixel outside the tiles. */
  get outsideValue(): number {
    return initialFogValue(this.#initial);
  }

  /** Keys of every tile that exists (base or preview). */
  tileKeys(): FogTileKey[] {
    const keys = new Set(this.#tiles.keys());
    for (const k of this.#previewTiles.keys()) keys.add(k);
    return [...keys];
  }

  /** A tile's pixels (with the preview on top), or undefined if it is all `outsideValue`. */
  tile(key: FogTileKey): Uint8Array | undefined {
    return this.#previewTiles.get(key)?.out ?? this.#tiles.get(key);
  }

  /** Fog value at a table-mm point (the pixel containing it). */
  valueAt(p: Vec2): number {
    const tx = Math.floor(p.x / FOG_TILE_MM);
    const ty = Math.floor(p.y / FOG_TILE_MM);
    const data = this.tile(fogTileKey(tx, ty));
    if (!data) return this.outsideValue;
    const i = Math.min(FOG_TILE_PX - 1, Math.floor((p.x - tx * FOG_TILE_MM) / FOG_PX_MM));
    const j = Math.min(FOG_TILE_PX - 1, Math.floor((p.y - ty * FOG_TILE_MM) / FOG_PX_MM));
    return data[j * FOG_TILE_PX + i]!;
  }

  /** Brings the raster up to date with `fog`. Returns the tiles that may have changed. */
  setFog(fog: Pick<Fog, 'initial' | 'operations'>): Set<FogTileKey> {
    const changed = new Set<FogTileKey>();
    const next = fog.operations.map((op, i) => this.#cache(op, i));
    if (!this.#hasFog || fog.initial !== this.#initial) {
      for (const k of this.#tiles.keys()) changed.add(k);
      this.#tiles.clear();
      this.#initial = fog.initial;
      this.#hasFog = true;
      this.#ops = next;
      for (const c of next) tilesInBounds(c.bounds, changed);
      for (const key of changed) this.#rebuildTile(key);
    } else {
      let k = 0;
      const old = this.#ops;
      while (k < old.length && k < next.length && old[k]!.json === next[k]!.json) k++;
      this.#ops = next;
      if (k === old.length) {
        // Only appended: rasterise the new operations onto the tiles.
        for (let i = k; i < next.length; i++) {
          const touched = new Set<FogTileKey>();
          tilesInBounds(next[i]!.bounds, touched);
          for (const key of touched) {
            const { tx, ty } = parseFogTileKey(key);
            applyToTile(next[i]!.op, tx, ty, this.#ensureTile(key), this.#scratch);
            changed.add(key);
          }
        }
      } else {
        for (let i = k; i < old.length; i++) tilesInBounds(old[i]!.bounds, changed);
        for (let i = k; i < next.length; i++) tilesInBounds(next[i]!.bounds, changed);
        for (const key of changed) this.#rebuildTile(key);
      }
    }
    // The preview is drawn on top of the base: refresh it (or drop it once it is part of the fog).
    const preview = this.#preview;
    if (preview) {
      if (fog.operations.some((op) => op.id === preview.op.id)) {
        for (const key of this.setPreview(null)) changed.add(key);
      } else {
        const op = preview.op;
        this.#preview = null;
        for (const key of this.#previewTiles.keys()) changed.add(key);
        this.#previewTiles.clear();
        for (const key of this.setPreview(op)) changed.add(key);
      }
    }
    return changed;
  }

  /**
   * Shows `op` on top of the fog until it is part of it (or `null` to remove
   * the preview). Returns the tiles that may have changed.
   */
  setPreview(op: FogOperation | null): Set<FogTileKey> {
    const changed = new Set<FogTileKey>();
    const prev = this.#preview;
    if (op && prev && extendsStroke(prev.op, op)) {
      // Same stroke, more points: only the new segments (from the last rasterised point on).
      const shape = op.shape as Extract<FogShape, { kind: 'stroke' }>;
      const from = prev.points - 1;
      const b = pointBounds(shape.pointsMm.slice(from), shape.radiusMm + FOG_PX_MM);
      this.#coverPreview(op, b, from, changed);
      this.#preview = { op, points: shape.pointsMm.length };
      return changed;
    }
    for (const key of this.#previewTiles.keys()) changed.add(key);
    this.#previewTiles.clear();
    this.#preview = null;
    if (!op) return changed;
    this.#coverPreview(op, fogShapeBounds(op.shape), 0, changed);
    this.#preview = { op, points: op.shape.kind === 'stroke' ? op.shape.pointsMm.length : 0 };
    return changed;
  }

  #coverPreview(op: FogOperation, b: Bounds, fromSegment: number, changed: Set<FogTileKey>) {
    const keys = new Set<FogTileKey>();
    tilesInBounds(b, keys);
    for (const key of keys) {
      const { tx, ty } = parseFogTileKey(key);
      let pt = this.#previewTiles.get(key);
      if (!pt) {
        const base = this.#tiles.get(key);
        pt = {
          cov: new Uint8Array(TILE_SIZE),
          out: base ? base.slice() : new Uint8Array(TILE_SIZE).fill(this.outsideValue),
        };
        this.#previewTiles.set(key, pt);
      }
      const written = coverShape(op.shape, tx, ty, pt.cov, fromSegment);
      if (!written) continue;
      const base = this.#tiles.get(key) ?? this.#uniform();
      blend(op.mode, base, pt.cov, pt.out, written);
      changed.add(key);
    }
  }

  #uniformTile: { value: number; data: Uint8Array } | null = null;
  #uniform(): Uint8Array {
    const v = this.outsideValue;
    if (this.#uniformTile?.value !== v) {
      this.#uniformTile = { value: v, data: new Uint8Array(TILE_SIZE).fill(v) };
    }
    return this.#uniformTile.data;
  }

  #cache(op: FogOperation, index: number): Cached {
    const prev = this.#ops[index];
    if (prev && prev.op === op) return prev;
    return { op, json: JSON.stringify(op), bounds: fogShapeBounds(op.shape) };
  }

  #ensureTile(key: FogTileKey): Uint8Array {
    let t = this.#tiles.get(key);
    if (!t) {
      t = new Uint8Array(TILE_SIZE).fill(this.outsideValue);
      this.#tiles.set(key, t);
    }
    return t;
  }

  /** Replays every operation that touches the tile, from the initial state. */
  #rebuildTile(key: FogTileKey): void {
    const { tx, ty } = parseFogTileKey(key);
    const x0 = tx * FOG_TILE_MM;
    const y0 = ty * FOG_TILE_MM;
    const x1 = x0 + FOG_TILE_MM;
    const y1 = y0 + FOG_TILE_MM;
    let data: Uint8Array | null = null;
    for (const c of this.#ops) {
      const b = c.bounds;
      if (b.maxX < x0 || b.minX > x1 || b.maxY < y0 || b.minY > y1) continue;
      data ??= this.#tiles.get(key)?.fill(this.outsideValue) ?? this.#ensureTile(key);
      applyToTile(c.op, tx, ty, data, this.#scratch);
    }
    if (!data) this.#tiles.delete(key);
  }
}

/** `next` is `prev` with more points appended (same stroke, mode and brush). */
function extendsStroke(prev: FogOperation, next: FogOperation): boolean {
  if (prev.id !== next.id || prev.mode !== next.mode) return false;
  const a = prev.shape;
  const b = next.shape;
  if (a.kind !== 'stroke' || b.kind !== 'stroke' || a.radiusMm !== b.radiusMm) return false;
  if (b.pointsMm.length < a.pointsMm.length) return false;
  for (let i = 0; i < a.pointsMm.length; i++) {
    if (a.pointsMm[i]!.x !== b.pointsMm[i]!.x || a.pointsMm[i]!.y !== b.pointsMm[i]!.y)
      return false;
  }
  return true;
}

/**
 * Builds the raster of a fog state from scratch, in one go: what a scene
 * loaded from disk shows. Used by tests and benchmarks.
 */
export function rasterizeFog(fog: Pick<Fog, 'initial' | 'operations'>): FogRaster {
  const r = new FogRaster();
  r.setFog(fog);
  return r;
}

/**
 * True when two rasters show exactly the same pixels everywhere (a tile one
 * of them doesn't have counts as all `outsideValue`).
 */
export function fogRastersEqual(a: FogRaster, b: FogRaster): boolean {
  if (a.outsideValue !== b.outsideValue) return false;
  const keys = new Set([...a.tileKeys(), ...b.tileKeys()]);
  for (const key of keys) {
    const da = a.tile(key);
    const db = b.tile(key);
    for (let k = 0; k < TILE_SIZE; k++) {
      const va = da ? da[k]! : a.outsideValue;
      const vb = db ? db[k]! : b.outsideValue;
      if (va !== vb) return false;
    }
  }
  return true;
}
