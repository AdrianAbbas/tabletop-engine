import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands/apply';
import type { Command } from './commands/schema';
import { createCampaignState, type CampaignState } from './schema/campaign';
import { createScene } from './schema/scene';
import { PlayerPayloadSchema, emptyPlayerPayload, publish, type PlayerPayload } from './publish';
import { clone, makeMap, makeState } from './test-fixtures';

/** Strings that only ever appear in DM-only places; none may reach the payload. */
const SECRET = 'DM-ONLY-SECRET';

/** Every key path the player payload may contain (`[]` = array element). */
const ALLOWED_PATHS = new Set([
  'payloadVersion',
  'revision',
  'scene',
  'scene.id',
  'scene.backgroundColor',
  'scene.grid',
  'scene.grid.type',
  'scene.grid.sizeMm',
  'scene.grid.originMm',
  'scene.grid.originMm.x',
  'scene.grid.originMm.y',
  'scene.grid.color',
  'scene.grid.opacity',
  'scene.grid.lineWidthMm',
  'scene.layers',
  ...['background', 'map', 'foreground'].flatMap((l) => [
    `scene.layers.${l}`,
    `scene.layers.${l}.visible`,
    `scene.layers.${l}.opacity`,
  ]),
  'scene.maps',
  ...[
    'id',
    'layer',
    'media',
    'asset',
    'centerMm',
    'centerMm.x',
    'centerMm.y',
    'widthMm',
    'heightMm',
    'rotationDeg',
    'opacity',
    'loop',
  ].map((k) => `scene.maps[].${k}`),
  'scene.fog',
  'scene.fog.enabled',
  'scene.fog.initial',
  'scene.fog.operations',
  'scene.fog.operations[].id',
  'scene.fog.operations[].mode',
  'scene.fog.operations[].shape',
  'scene.fog.operations[].shape.kind',
  'scene.fog.operations[].shape.minMm',
  'scene.fog.operations[].shape.minMm.x',
  'scene.fog.operations[].shape.minMm.y',
  'scene.fog.operations[].shape.widthMm',
  'scene.fog.operations[].shape.heightMm',
  'scene.fog.operations[].shape.centerMm',
  'scene.fog.operations[].shape.centerMm.x',
  'scene.fog.operations[].shape.centerMm.y',
  'scene.fog.operations[].shape.radiusMm',
  'scene.fog.operations[].shape.pointsMm',
  'scene.fog.operations[].shape.pointsMm[].x',
  'scene.fog.operations[].shape.pointsMm[].y',
]);

function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => keyPaths(v, `${prefix}[]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return [path, ...keyPaths(v, path)];
  });
}

function expectNoSecrets(payload: PlayerPayload) {
  const json = JSON.stringify(payload);
  expect(json).not.toContain(SECRET);
  for (const path of keyPaths(payload)) expect(ALLOWED_PATHS).toContain(path);
}

/** A campaign where every DM-only field holds a secret marker. */
function secretState(): CampaignState {
  const state = makeState();
  state.campaign.name = `${SECRET} campaign name`;
  const s1 = state.scenes['s1']!;
  s1.name = `${SECRET} scene name`;
  s1.notes = `${SECRET}: the innkeeper is the dragon`;
  s1.maps = s1.maps.map((m) => ({ ...m, name: `${SECRET} ${m.name}` }));
  s1.maps.push(
    makeMap('m-hidden', {
      name: `${SECRET} hidden`,
      asset: `${SECRET}-hidden.webp`,
      visible: false,
    }),
    makeMap('m-fg', {
      name: `${SECRET} fg`,
      layer: 'foreground',
      asset: `${SECRET}-hidden-layer.webp`,
    }),
  );
  s1.layers.foreground.visible = false;
  const s2 = state.scenes['s2']!;
  s2.name = `${SECRET} other scene`;
  s2.notes = `${SECRET} notes of a scene that is not active`;
  s2.maps = [makeMap('m-s2', { asset: `${SECRET}-other-scene.webp` })];
  return state;
}

describe('publish()', () => {
  it('returns an empty payload when no scene is active', () => {
    const state = makeState();
    state.campaign.activeSceneId = null;
    expect(publish(state, 3)).toEqual(emptyPlayerPayload(3));
  });

  it('never contains DM notes, names, hidden maps, hidden layers or other scenes', () => {
    const state = secretState();
    const payload = publish(state, 1);
    expectNoSecrets(payload);
    expect(payload.scene?.id).toBe('s1');
    expect(payload.scene?.maps.map((m) => m.id)).toEqual(['m-bg', 'm-cave']);
    expect(payload.scene?.layers.foreground.visible).toBe(false);
  });

  it('only contains allow-listed fields (new model fields stay DM-only by default)', () => {
    const state = makeState();
    const s1 = state.scenes['s1']!;
    s1.fog.operations.push(
      {
        id: 'r',
        mode: 'reveal',
        shape: { kind: 'rect', minMm: { x: 0, y: 0 }, widthMm: 5, heightMm: 5 },
      },
      {
        id: 'p',
        mode: 'hide',
        shape: {
          kind: 'polygon',
          pointsMm: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
          ],
        },
      },
      {
        id: 's',
        mode: 'reveal',
        shape: { kind: 'stroke', pointsMm: [{ x: 0, y: 0 }], radiusMm: 2 },
      },
    );
    const paths = new Set(keyPaths(publish(state, 0)));
    for (const path of paths) expect(ALLOWED_PATHS).toContain(path);
    // And the fixture exercises every allowed path, so the list has no dead entries.
    for (const path of ALLOWED_PATHS) expect(paths).toContain(path);
  });

  it('the payload schema rejects any extra field', () => {
    const payload = publish(makeState(), 0);
    expect(() => PlayerPayloadSchema.parse({ ...payload, notes: 'x' })).toThrow();
    expect(() =>
      PlayerPayloadSchema.parse({ ...payload, scene: { ...payload.scene, notes: 'x' } }),
    ).toThrow();
    expect(() =>
      PlayerPayloadSchema.parse({
        ...payload,
        scene: { ...payload.scene, maps: [{ ...payload.scene!.maps[0], name: 'x' }] },
      }),
    ).toThrow();
  });

  it('does not mutate the state or alias it', () => {
    const state = secretState();
    const before = clone(state);
    const payload = publish(state, 0);
    expect(state).toEqual(before);
    payload.scene!.maps[0]!.centerMm.x = 999_999;
    payload.scene!.fog.operations.length = 0;
    payload.scene!.grid.originMm.x = 999_999;
    expect(state).toEqual(before);
  });

  it('stays clean across random sequences of DM edits', () => {
    // Small deterministic PRNG so failures are reproducible.
    let seed = 1234567;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

    let state = createCampaignState({ id: 'c', name: `${SECRET} campaign` });
    const sceneIds: string[] = [];
    for (let step = 0; step < 400; step++) {
      const sceneId = sceneIds.length ? pick(sceneIds) : undefined;
      const options: (() => Command | undefined | '')[] = [
        () => {
          const id = `s${step}`;
          const scene = createScene({ id, name: `${SECRET} ${id}` });
          scene.notes = `${SECRET} notes ${id}`;
          sceneIds.push(id);
          return { type: 'scene.create', scene };
        },
        () => sceneId && { type: 'scene.setActive', sceneId },
        () => sceneId && { type: 'scene.update', sceneId, patch: { notes: `${SECRET} ${step}` } },
        () => {
          if (!sceneId) return undefined;
          const visible = rand() < 0.5;
          const map = makeMap(`m${step}`, {
            name: `${SECRET} map ${step}`,
            visible,
            // A hidden map's file name must not leak either.
            asset: visible ? `m${step}.webp` : `${SECRET}-m${step}.webp`,
            layer: pick(['background', 'map', 'foreground'] as const),
          });
          return { type: 'map.add', sceneId, map };
        },
        () =>
          sceneId && {
            type: 'layer.update',
            sceneId,
            layer: pick(['background', 'map', 'foreground'] as const),
            patch: { visible: rand() < 0.5 },
          },
      ];
      const command = pick(options)() || undefined;
      if (!command) continue;
      state = applyCommand(state, command).state;
      const payload = publish(state, step);
      expect(JSON.stringify(payload)).not.toContain(SECRET);
      for (const path of keyPaths(payload)) expect(ALLOWED_PATHS).toContain(path);
      for (const m of payload.scene?.maps ?? []) {
        const source = state.scenes[payload.scene!.id]!.maps.find((x) => x.id === m.id)!;
        expect(source.visible).toBe(true);
        expect(state.scenes[payload.scene!.id]!.layers[source.layer].visible).toBe(true);
      }
    }
    expect(sceneIds.length).toBeGreaterThan(10);
  });
});
