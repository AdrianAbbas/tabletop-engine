import type { CampaignState } from './schema/campaign';
import type { FogOperation } from './schema/fog';
import type { MapItem } from './schema/map';
import { SCHEMA_VERSION } from './schema/common';
import { createScene } from './schema/scene';

/** Test fixtures shared by the core unit tests. Not exported from the package. */

export function makeMap(id: string, overrides: Partial<MapItem> = {}): MapItem {
  return {
    id,
    name: `Map ${id}`,
    layer: 'map',
    media: 'image',
    asset: `${id}.webp`,
    centerMm: { x: 762, y: 457.2 },
    widthMm: 1524,
    heightMm: 914.4,
    rotationDeg: 0,
    opacity: 1,
    visible: true,
    loop: false,
    ...overrides,
  };
}

export function makeFogOp(id: string, mode: FogOperation['mode'] = 'reveal'): FogOperation {
  return { id, mode, shape: { kind: 'circle', centerMm: { x: 100, y: 100 }, radiusMm: 50 } };
}

/** Campaign with two scenes; s1 is active and has two maps and two fog operations. */
export function makeState(): CampaignState {
  const s1 = createScene({ id: 's1', name: 'Goblin cave' });
  s1.maps = [
    makeMap('m-bg', { layer: 'background' }),
    makeMap('m-cave', { media: 'video', asset: 'cave.webm', loop: true }),
  ];
  s1.fog.operations = [makeFogOp('f1'), makeFogOp('f2', 'hide')];
  const s2 = createScene({ id: 's2', name: 'Village' });
  return {
    campaign: {
      schemaVersion: SCHEMA_VERSION,
      id: 'c1',
      name: 'Lost Mine',
      sceneIds: ['s1', 's2'],
      folders: [],
      activeSceneId: 's1',
    },
    scenes: { s1, s2 },
  };
}

/** Deep copy of JSON-safe data (core has no DOM/Node lib types, so no structuredClone). */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
