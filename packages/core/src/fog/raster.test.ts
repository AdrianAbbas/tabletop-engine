import { describe, expect, it } from 'vitest';
import { createScene } from '../schema/scene';
import { parseSceneDocument } from '../schema/migrations';
import type { Fog, FogOperation, FogShape } from '../schema/fog';
import { applyCommand } from '../commands/apply';
import { createCampaignState } from '../schema/campaign';
import {
  FOG_OPAQUE,
  FOG_PX_MM,
  FOG_TILE_MM,
  FogRaster,
  fogRastersEqual,
  rasterizeFog,
} from './raster';

let nextId = 0;
const op = (mode: FogOperation['mode'], shape: FogShape): FogOperation => ({
  id: `op-${++nextId}`,
  mode,
  shape,
});

/** A deterministic pseudo-random generator (tests must not depend on Math.random). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** A busy fog: every shape kind, both modes, across tile borders and negative coordinates. */
function busyOps(seed = 1, count = 60): FogOperation[] {
  const r = rng(seed);
  const ops: FogOperation[] = [];
  const pt = () => ({ x: (r() - 0.5) * 900, y: (r() - 0.5) * 600 });
  for (let i = 0; i < count; i++) {
    const mode = r() < 0.7 ? 'reveal' : 'hide';
    const k = i % 4;
    if (k === 0) {
      const points = [pt()];
      for (let j = 0; j < 30; j++) {
        const last = points[points.length - 1]!;
        points.push({ x: last.x + (r() - 0.5) * 40, y: last.y + (r() - 0.5) * 40 });
      }
      ops.push(op(mode, { kind: 'stroke', pointsMm: points, radiusMm: 3 + r() * 30 }));
    } else if (k === 1) {
      ops.push(
        op(mode, { kind: 'rect', minMm: pt(), widthMm: 5 + r() * 200, heightMm: 5 + r() * 150 }),
      );
    } else if (k === 2) {
      ops.push(op(mode, { kind: 'circle', centerMm: pt(), radiusMm: 2 + r() * 120 }));
    } else {
      const c = pt();
      const n = 3 + Math.floor(r() * 8);
      const pointsMm = Array.from({ length: n }, (_, j) => {
        const a = (j / n) * Math.PI * 2;
        const rad = 20 + r() * 150;
        return { x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad };
      });
      ops.push(op(mode, { kind: 'polygon', pointsMm }));
    }
  }
  return ops;
}

const fog = (operations: FogOperation[], initial: Fog['initial'] = 'hidden'): Fog => ({
  enabled: true,
  initial,
  operations,
});

describe('fog raster shapes', () => {
  it('starts fully fogged (hide all) or fully clear (reveal all)', () => {
    expect(rasterizeFog(fog([])).valueAt({ x: 12345, y: -999 })).toBe(FOG_OPAQUE);
    expect(rasterizeFog(fog([], 'revealed')).valueAt({ x: 0, y: 0 })).toBe(0);
  });

  it('reveals a circle with an anti-aliased edge one pixel wide', () => {
    const r = rasterizeFog(
      fog([op('reveal', { kind: 'circle', centerMm: { x: 10, y: 10 }, radiusMm: 20 })]),
    );
    expect(r.valueAt({ x: 10, y: 10 })).toBe(0);
    expect(r.valueAt({ x: 10 + 19, y: 10 })).toBe(0);
    expect(r.valueAt({ x: 10 + 21, y: 10 })).toBe(FOG_OPAQUE);
    // A pixel centred exactly on the edge is half covered.
    const edge = r.valueAt({ x: 10 + 20 - FOG_PX_MM / 2 + 0.01, y: 10 + FOG_PX_MM / 2 - 0.01 });
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(FOG_OPAQUE);
  });

  it('reveals a pixel-aligned rectangle exactly', () => {
    const r = rasterizeFog(
      fog([op('reveal', { kind: 'rect', minMm: { x: -10, y: 0 }, widthMm: 20, heightMm: 5 })]),
    );
    expect(r.valueAt({ x: -9.9, y: 0.1 })).toBe(0);
    expect(r.valueAt({ x: 9.9, y: 4.9 })).toBe(0);
    expect(r.valueAt({ x: -10.1, y: 2 })).toBe(FOG_OPAQUE);
    expect(r.valueAt({ x: 10.1, y: 2 })).toBe(FOG_OPAQUE);
    expect(r.valueAt({ x: 0, y: 5.1 })).toBe(FOG_OPAQUE);
  });

  it('fills a polygon (even–odd) and leaves the outside alone', () => {
    const r = rasterizeFog(
      fog([
        op('reveal', {
          kind: 'polygon',
          pointsMm: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 0, y: 100 },
          ],
        }),
      ]),
    );
    expect(r.valueAt({ x: 20, y: 20 })).toBe(0);
    expect(r.valueAt({ x: 80, y: 80 })).toBe(FOG_OPAQUE);
  });

  it('paints a brush stroke along its path, not denser where it crosses itself', () => {
    const r = rasterizeFog(
      fog(
        [
          op('hide', {
            kind: 'stroke',
            pointsMm: [
              { x: 0, y: 0 },
              { x: 200, y: 0 },
              { x: 100, y: -50 },
              { x: 100, y: 50 },
            ],
            radiusMm: 5,
          }),
        ],
        'revealed',
      ),
    );
    expect(r.valueAt({ x: 150, y: 3 })).toBe(FOG_OPAQUE);
    expect(r.valueAt({ x: 100, y: 0 })).toBe(FOG_OPAQUE);
    expect(r.valueAt({ x: 150, y: 20 })).toBe(0);
  });

  it('re-fogs a revealed area with hide', () => {
    const c = { x: 0, y: 0 };
    const r = rasterizeFog(
      fog([
        op('reveal', { kind: 'circle', centerMm: c, radiusMm: 50 }),
        op('hide', { kind: 'circle', centerMm: c, radiusMm: 20 }),
      ]),
    );
    expect(r.valueAt(c)).toBe(FOG_OPAQUE);
    expect(r.valueAt({ x: 35, y: 0 })).toBe(0);
  });

  it('crosses tile borders without seams', () => {
    // A rectangle straddling four tiles is clear on both sides of every border.
    const r = rasterizeFog(
      fog([
        op('reveal', {
          kind: 'rect',
          minMm: { x: FOG_TILE_MM - 30, y: -30 },
          widthMm: 60,
          heightMm: 60,
        }),
      ]),
    );
    for (const dx of [-FOG_PX_MM / 2, FOG_PX_MM / 2]) {
      for (const dy of [-FOG_PX_MM / 2, FOG_PX_MM / 2]) {
        expect(r.valueAt({ x: FOG_TILE_MM + dx, y: dy })).toBe(0);
      }
    }
  });
});

describe('fog raster: save/load and incremental updates are pixel-identical', () => {
  it('a scene saved to JSON and loaded back shows byte-identical fog (roadmap 1.5 acceptance)', () => {
    const scene = createScene({ id: 'cave', name: 'Cave' });
    scene.fog = fog(busyOps(7, 80));
    const before = rasterizeFog(scene.fog);
    // What saving to disk and loading again does: JSON text → parse → migrate + validate.
    const loaded = parseSceneDocument(JSON.parse(JSON.stringify(scene)));
    expect(loaded.fog).toEqual(scene.fog);
    const after = rasterizeFog(loaded.fog);
    expect(fogRastersEqual(before, after)).toBe(true);
    expect(before.tileKeys().length).toBeGreaterThan(4);
  });

  it('is deterministic (same fog → same bytes) and sensitive to any change', () => {
    const ops = busyOps(3, 40);
    expect(
      fogRastersEqual(
        rasterizeFog(fog(ops)),
        rasterizeFog(fog(JSON.parse(JSON.stringify(ops)) as FogOperation[])),
      ),
    ).toBe(true);
    const nudged = JSON.parse(JSON.stringify(ops)) as FogOperation[];
    const shape = nudged[5]!.shape;
    if (shape.kind === 'rect') shape.widthMm += 1;
    else if (shape.kind === 'circle') shape.radiusMm += 1;
    else shape.pointsMm[0]!.x += 1;
    expect(fogRastersEqual(rasterizeFog(fog(ops)), rasterizeFog(fog(nudged)))).toBe(false);
  });

  it('appending operations one by one equals building from scratch', () => {
    const ops = busyOps(11, 50);
    const live = new FogRaster();
    live.setFog(fog([]));
    for (let i = 1; i <= ops.length; i++) live.setFog(fog(ops.slice(0, i)));
    expect(fogRastersEqual(live, rasterizeFog(fog(ops)))).toBe(true);
  });

  it('undo (removing operations from the end or the middle) equals building from scratch', () => {
    const ops = busyOps(5, 40);
    const live = rasterizeFog(fog(ops));
    const fewer = ops.slice(0, 30);
    const changed = live.setFog(fog(fewer));
    expect(changed.size).toBeGreaterThan(0);
    expect(fogRastersEqual(live, rasterizeFog(fog(fewer)))).toBe(true);
    const middle = [...ops.slice(0, 10), ...ops.slice(15)];
    live.setFog(fog(middle));
    expect(fogRastersEqual(live, rasterizeFog(fog(middle)))).toBe(true);
    live.setFog(fog(ops));
    expect(fogRastersEqual(live, rasterizeFog(fog(ops)))).toBe(true);
  });

  it('hide all / reveal all clear everything', () => {
    const live = rasterizeFog(fog(busyOps(2, 20)));
    live.setFog(fog([], 'revealed'));
    expect(fogRastersEqual(live, rasterizeFog(fog([], 'revealed')))).toBe(true);
    expect(live.tileKeys()).toEqual([]);
    live.setFog(fog([]));
    expect(live.valueAt({ x: 0, y: 0 })).toBe(FOG_OPAQUE);
  });

  it('reports exactly the tiles that changed when appending', () => {
    const live = rasterizeFog(fog([]));
    const changed = live.setFog(
      fog([op('reveal', { kind: 'circle', centerMm: { x: 64, y: 64 }, radiusMm: 10 })]),
    );
    expect([...changed]).toEqual(['0,0']);
  });

  it('round-trips through the fog commands (add, undo, redo) pixel-identically', () => {
    let state = createCampaignState({ id: 'c', name: 'Camp' });
    const scene = createScene({ id: 's', name: 'S' });
    state = applyCommand(state, { type: 'scene.create', scene }).state;
    const live = rasterizeFog(state.scenes['s']!.fog);
    const ops = busyOps(9, 12);
    const inverses = [];
    for (const o of ops) {
      const res = applyCommand(state, { type: 'fog.addOperation', sceneId: 's', operation: o });
      state = res.state;
      inverses.push(res.inverse);
      live.setFog(state.scenes['s']!.fog);
    }
    const full = rasterizeFog(state.scenes['s']!.fog);
    expect(fogRastersEqual(live, full)).toBe(true);
    for (const inv of inverses.reverse()) {
      state = applyCommand(state, inv).state;
      live.setFog(state.scenes['s']!.fog);
    }
    expect(fogRastersEqual(live, rasterizeFog(fog([])))).toBe(true);
  });
});

describe('fog raster preview (painting before the stroke is committed)', () => {
  const strokePoints = () => {
    const r = rng(42);
    const pts = [{ x: -100, y: 30 }];
    for (let i = 0; i < 120; i++) {
      const p = pts[pts.length - 1]!;
      pts.push({ x: p.x + 2 + r() * 4, y: p.y + (r() - 0.5) * 8 });
    }
    return pts;
  };

  it('a stroke grown point by point looks exactly like the committed stroke', () => {
    const base = busyOps(4, 20);
    const live = rasterizeFog(fog(base));
    const pts = strokePoints();
    const id = 'painting';
    for (let n = 1; n <= pts.length; n++) {
      live.setPreview({
        id,
        mode: 'reveal',
        shape: { kind: 'stroke', pointsMm: pts.slice(0, n), radiusMm: 12 },
      });
    }
    const committed: FogOperation = {
      id,
      mode: 'reveal',
      shape: { kind: 'stroke', pointsMm: pts, radiusMm: 12 },
    };
    const expected = rasterizeFog(fog([...base, committed]));
    expect(fogRastersEqual(live, expected)).toBe(true);
    // Committing drops the preview; the pixels stay the same.
    live.setFog(fog([...base, committed]));
    expect(fogRastersEqual(live, expected)).toBe(true);
  });

  it('removing the preview restores the fog exactly; the base is never changed', () => {
    const base = busyOps(8, 10);
    const live = rasterizeFog(fog(base));
    live.setPreview(
      op('reveal', { kind: 'rect', minMm: { x: -300, y: -200 }, widthMm: 600, heightMm: 400 }),
    );
    expect(live.valueAt({ x: 0, y: 0 })).toBe(0);
    live.setPreview(null);
    expect(fogRastersEqual(live, rasterizeFog(fog(base)))).toBe(true);
  });

  it('keeps the preview on top while the base fog changes (e.g. undo during a drag)', () => {
    const base = busyOps(6, 10);
    const live = rasterizeFog(fog(base));
    const preview = op('hide', { kind: 'circle', centerMm: { x: 0, y: 0 }, radiusMm: 40 });
    live.setPreview(preview);
    live.setFog(fog(base.slice(0, 5)));
    const expected = rasterizeFog(fog([...base.slice(0, 5), preview]));
    expect(fogRastersEqual(live, expected)).toBe(true);
  });

  it('paints fast enough for 60 fps: extending a stroke costs well under a frame', () => {
    const live = rasterizeFog(fog(busyOps(1, 30)));
    const pts = strokePoints();
    const t0 = Date.now();
    for (let n = 1; n <= pts.length; n++) {
      live.setPreview({
        id: 'fast',
        mode: 'reveal',
        shape: { kind: 'stroke', pointsMm: pts.slice(0, n), radiusMm: 25 },
      });
    }
    const perPoint = (Date.now() - t0) / pts.length;
    // Generous for slow CI machines; typically well under 1 ms per point.
    expect(perPoint).toBeLessThan(8);
  });
});
