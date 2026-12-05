import { describe, expect, it } from 'vitest';
import { CampaignStateSchema, type CampaignState } from '../schema/campaign';
import type { FogShape } from '../schema/fog';
import { createScene } from '../schema/scene';
import { clone, makeFogOp, makeMap, makeState } from '../test-fixtures';
import { CommandError, applyCommand } from './apply';
import { History } from './history';
import { SimpleCommandSchema, type Command, type CommandType } from './schema';

/**
 * Executes `cmd` through a History and checks the undo/redo round-trip:
 * the input is never mutated, the result is a valid state, undo restores the
 * exact previous state, redo restores the exact result (twice over).
 */
function roundTrip(state: CampaignState, cmd: Command): CampaignState {
  const before = clone(state);
  const history = new History(state);
  history.execute(cmd);
  const after = clone(history.state);

  expect(state).toEqual(before);
  expect(CampaignStateSchema.safeParse(history.state).success).toBe(true);
  expect(history.state).not.toEqual(before);

  expect(history.undo()).toBe(true);
  expect(history.state).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(history.state).toEqual(after);
  expect(history.undo()).toBe(true);
  expect(history.state).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(history.state).toEqual(after);
  return after;
}

/** Expects `cmd` to be rejected with CommandError, leaving `state` untouched. */
function rejects(state: CampaignState, cmd: unknown, message?: RegExp): void {
  const before = clone(state);
  expect(() => applyCommand(state, cmd)).toThrow(CommandError);
  if (message) expect(() => applyCommand(state, cmd)).toThrow(message);
  expect(state).toEqual(before);
}

const tested = new Set<CommandType>();
function cmd<C extends Command>(c: C): C {
  tested.add(c.type);
  return c;
}

describe('campaign.update', () => {
  it('renames the campaign, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'campaign.update', patch: { name: 'Curse of Strahd' } }),
    );
    expect(after.campaign.name).toBe('Curse of Strahd');
  });
  it('rejects an empty patch or empty name', () => {
    rejects(makeState(), { type: 'campaign.update', patch: {} });
    rejects(makeState(), { type: 'campaign.update', patch: { name: '   ' } });
  });
});

describe('scene.create', () => {
  it('appends a scene by default, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'scene.create', scene: createScene({ id: 's3', name: 'Tavern' }) }),
    );
    expect(after.campaign.sceneIds).toEqual(['s1', 's2', 's3']);
    expect(after.scenes['s3']?.name).toBe('Tavern');
  });
  it('inserts at an index, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'scene.create', scene: createScene({ id: 's0', name: 'Intro' }), index: 0 }),
    );
    expect(after.campaign.sceneIds).toEqual(['s0', 's1', 's2']);
  });
  it('rejects a duplicate id, an out-of-range index and an invalid scene', () => {
    const state = makeState();
    rejects(
      state,
      { type: 'scene.create', scene: createScene({ id: 's1', name: 'Dup' }) },
      /already exists/,
    );
    rejects(
      state,
      { type: 'scene.create', scene: createScene({ id: 's9', name: 'X' }), index: 5 },
      /range/,
    );
    rejects(state, {
      type: 'scene.create',
      scene: { ...createScene({ id: 's9', name: 'X' }), grid: null },
    });
  });
});

describe('scene.delete', () => {
  it('deletes an inactive scene, round-trips', () => {
    const after = roundTrip(makeState(), cmd({ type: 'scene.delete', sceneId: 's2' }));
    expect(after.campaign.sceneIds).toEqual(['s1']);
    expect(after.scenes['s2']).toBeUndefined();
    expect(after.campaign.activeSceneId).toBe('s1');
  });
  it('deleting the active scene clears activeSceneId; undo restores it and its position', () => {
    const after = roundTrip(makeState(), { type: 'scene.delete', sceneId: 's1' });
    expect(after.campaign.activeSceneId).toBeNull();
    expect(after.campaign.sceneIds).toEqual(['s2']);
  });
  it('rejects an unknown scene', () => {
    rejects(makeState(), { type: 'scene.delete', sceneId: 'nope' }, /unknown scene/);
  });
});

describe('scene.duplicate', () => {
  it('copies a scene under a new id right after the original, round-trips', () => {
    const state = makeState();
    const after = roundTrip(
      state,
      cmd({ type: 'scene.duplicate', sceneId: 's1', newId: 's1b', name: 'Copy' }),
    );
    expect(after.campaign.sceneIds.indexOf('s1b')).toBe(after.campaign.sceneIds.indexOf('s1') + 1);
    expect(after.scenes.s1b).toEqual({ ...state.scenes.s1, id: 's1b', name: 'Copy' });
  });
  it('rejects an unknown scene or a taken id', () => {
    rejects(makeState(), { type: 'scene.duplicate', sceneId: 'x', newId: 'y', name: 'Y' });
    rejects(makeState(), { type: 'scene.duplicate', sceneId: 's1', newId: 's2', name: 'Y' });
  });
});

describe('scene.update', () => {
  it('changes name, DM notes and background colour, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({
        type: 'scene.update',
        sceneId: 's2',
        patch: {
          name: 'Village at night',
          notes: 'The mayor is a vampire.',
          backgroundColor: '#102030',
        },
      }),
    );
    expect(after.scenes['s2']).toMatchObject({
      name: 'Village at night',
      notes: 'The mayor is a vampire.',
      backgroundColor: '#102030',
    });
  });
  it('rejects a bad colour', () => {
    rejects(makeState(), {
      type: 'scene.update',
      sceneId: 's1',
      patch: { backgroundColor: 'red' },
    });
  });
});

describe('scene.move', () => {
  it('reorders scenes, round-trips', () => {
    const after = roundTrip(makeState(), cmd({ type: 'scene.move', sceneId: 's2', toIndex: 0 }));
    expect(after.campaign.sceneIds).toEqual(['s2', 's1']);
  });
  it('rejects out-of-range index and unknown scene', () => {
    rejects(makeState(), { type: 'scene.move', sceneId: 's2', toIndex: 2 }, /range/);
    rejects(makeState(), { type: 'scene.move', sceneId: 'x', toIndex: 0 }, /unknown scene/);
    rejects(makeState(), { type: 'scene.move', sceneId: 's2', toIndex: -1 });
  });
});

describe('scene.setActive', () => {
  it('switches the active scene, round-trips', () => {
    const after = roundTrip(makeState(), cmd({ type: 'scene.setActive', sceneId: 's2' }));
    expect(after.campaign.activeSceneId).toBe('s2');
  });
  it('clears the active scene, round-trips', () => {
    const after = roundTrip(makeState(), { type: 'scene.setActive', sceneId: null });
    expect(after.campaign.activeSceneId).toBeNull();
  });
  it('rejects an unknown scene', () => {
    rejects(makeState(), { type: 'scene.setActive', sceneId: 'x' }, /unknown scene/);
  });
});

describe('grid.update', () => {
  it('switches to a hex grid and recolours it, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({
        type: 'grid.update',
        sceneId: 's1',
        patch: { type: 'hex-pointy', color: '#ffcc00', opacity: 0.25, originMm: { x: 5, y: 7 } },
      }),
    );
    expect(after.scenes['s1']?.grid).toMatchObject({
      type: 'hex-pointy',
      color: '#ffcc00',
      opacity: 0.25,
    });
    expect(after.scenes['s1']?.grid.sizeMm).toBe(25.4);
  });
  it('changes cell size in table-mm (calibration), round-trips', () => {
    const after = roundTrip(makeState(), {
      type: 'grid.update',
      sceneId: 's1',
      patch: { sizeMm: 25.0 },
    });
    expect(after.scenes['s1']?.grid.sizeMm).toBe(25.0);
  });
  it('rejects invalid values', () => {
    const s = makeState();
    rejects(s, { type: 'grid.update', sceneId: 's1', patch: { sizeMm: 0 } });
    rejects(s, { type: 'grid.update', sceneId: 's1', patch: { opacity: 1.5 } });
    rejects(s, { type: 'grid.update', sceneId: 's1', patch: { type: 'triangle' } });
    rejects(s, { type: 'grid.update', sceneId: 's1', patch: { sizeMm: Number.POSITIVE_INFINITY } });
    rejects(s, { type: 'grid.update', sceneId: 's1', patch: { unknownField: 1 } });
  });
});

describe('layer.update', () => {
  it('hides the foreground layer and sets map-layer opacity, round-trips', () => {
    let state = roundTrip(
      makeState(),
      cmd({ type: 'layer.update', sceneId: 's1', layer: 'foreground', patch: { visible: false } }),
    );
    expect(state.scenes['s1']?.layers.foreground.visible).toBe(false);
    state = roundTrip(state, {
      type: 'layer.update',
      sceneId: 's1',
      layer: 'map',
      patch: { opacity: 0.4 },
    });
    expect(state.scenes['s1']?.layers.map).toEqual({ visible: true, opacity: 0.4 });
  });
  it('rejects an unknown layer', () => {
    rejects(makeState(), {
      type: 'layer.update',
      sceneId: 's1',
      layer: 'sky',
      patch: { visible: false },
    });
  });
});

describe('map.add', () => {
  it('appends a map, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'map.add', sceneId: 's2', map: makeMap('m-new') }),
    );
    expect(after.scenes['s2']?.maps.map((m) => m.id)).toEqual(['m-new']);
  });
  it('inserts at an index, round-trips', () => {
    const after = roundTrip(makeState(), {
      type: 'map.add',
      sceneId: 's1',
      map: makeMap('m-mid', { layer: 'foreground' }),
      index: 1,
    });
    expect(after.scenes['s1']?.maps.map((m) => m.id)).toEqual(['m-bg', 'm-mid', 'm-cave']);
  });
  it('rejects duplicates, bad index and invalid maps', () => {
    const s = makeState();
    rejects(s, { type: 'map.add', sceneId: 's1', map: makeMap('m-bg') }, /already exists/);
    rejects(s, { type: 'map.add', sceneId: 's1', map: makeMap('m-x'), index: 3 }, /range/);
    rejects(s, { type: 'map.add', sceneId: 's1', map: makeMap('m-x', { widthMm: -1 }) });
    rejects(s, { type: 'map.add', sceneId: 'x', map: makeMap('m-x') }, /unknown scene/);
  });
});

describe('map.remove', () => {
  it('removes a map; undo puts it back at the same index', () => {
    const after = roundTrip(makeState(), cmd({ type: 'map.remove', sceneId: 's1', mapId: 'm-bg' }));
    expect(after.scenes['s1']?.maps.map((m) => m.id)).toEqual(['m-cave']);
  });
  it('rejects an unknown map', () => {
    rejects(makeState(), { type: 'map.remove', sceneId: 's1', mapId: 'nope' }, /unknown map/);
  });
});

describe('map.update', () => {
  it('moves, scales and rotates a map in table-mm, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({
        type: 'map.update',
        sceneId: 's1',
        mapId: 'm-cave',
        patch: { centerMm: { x: 10, y: 20 }, widthMm: 500, heightMm: 300, rotationDeg: 90 },
      }),
    );
    expect(after.scenes['s1']?.maps[1]).toMatchObject({
      centerMm: { x: 10, y: 20 },
      widthMm: 500,
      heightMm: 300,
      rotationDeg: 90,
    });
  });
  it('changes layer, opacity, visibility and loop, round-trips', () => {
    const after = roundTrip(makeState(), {
      type: 'map.update',
      sceneId: 's1',
      mapId: 'm-cave',
      patch: { layer: 'foreground', opacity: 0.5, visible: false, loop: false },
    });
    expect(after.scenes['s1']?.maps[1]).toMatchObject({
      layer: 'foreground',
      opacity: 0.5,
      visible: false,
    });
  });
  it('cannot change the id; rejects bad values and unknown maps', () => {
    const s = makeState();
    rejects(s, { type: 'map.update', sceneId: 's1', mapId: 'm-cave', patch: { id: 'other' } });
    rejects(s, { type: 'map.update', sceneId: 's1', mapId: 'm-cave', patch: { heightMm: 0 } });
    rejects(s, {
      type: 'map.update',
      sceneId: 's1',
      mapId: 'm-cave',
      patch: { rotationDeg: Number.NaN },
    });
    rejects(
      s,
      { type: 'map.update', sceneId: 's1', mapId: 'nope', patch: { visible: false } },
      /unknown map/,
    );
  });
});

describe('map.move', () => {
  it('reorders maps, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'map.move', sceneId: 's1', mapId: 'm-bg', toIndex: 1 }),
    );
    expect(after.scenes['s1']?.maps.map((m) => m.id)).toEqual(['m-cave', 'm-bg']);
  });
  it('rejects out-of-range index', () => {
    rejects(makeState(), { type: 'map.move', sceneId: 's1', mapId: 'm-bg', toIndex: 2 }, /range/);
  });
});

describe('fog.setEnabled', () => {
  it('turns fog on and off, round-trips', () => {
    const on = roundTrip(
      makeState(),
      cmd({ type: 'fog.setEnabled', sceneId: 's1', enabled: true }),
    );
    expect(on.scenes['s1']?.fog.enabled).toBe(true);
    const off = roundTrip(on, cmd({ type: 'fog.setEnabled', sceneId: 's1', enabled: false }));
    expect(off.scenes['s1']?.fog.enabled).toBe(false);
  });
});

describe('fog.addOperation', () => {
  it('adds each shape kind (rect, circle, polygon, brush stroke), round-trips', () => {
    let state = makeState();
    const shapes: FogShape[] = [
      { kind: 'rect', minMm: { x: 0, y: 0 }, widthMm: 100, heightMm: 50 },
      { kind: 'circle', centerMm: { x: 300, y: 300 }, radiusMm: 76.2 },
      {
        kind: 'polygon',
        pointsMm: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 50, y: 80 },
        ],
      },
      {
        kind: 'stroke',
        pointsMm: [
          { x: 0, y: 0 },
          { x: 25.4, y: 25.4 },
        ],
        radiusMm: 12.7,
      },
    ];
    shapes.forEach((shape, i) => {
      state = roundTrip(
        state,
        cmd({
          type: 'fog.addOperation',
          sceneId: 's2',
          operation: { id: `op${i}`, mode: i % 2 ? 'hide' : 'reveal', shape: clone(shape) },
        }),
      );
    });
    expect(state.scenes['s2']?.fog.operations.map((o) => o.shape.kind)).toEqual([
      'rect',
      'circle',
      'polygon',
      'stroke',
    ]);
  });
  it('inserts at an index, round-trips', () => {
    const after = roundTrip(makeState(), {
      type: 'fog.addOperation',
      sceneId: 's1',
      operation: makeFogOp('f0'),
      index: 0,
    });
    expect(after.scenes['s1']?.fog.operations.map((o) => o.id)).toEqual(['f0', 'f1', 'f2']);
  });
  it('rejects duplicate ids and invalid shapes', () => {
    const s = makeState();
    rejects(
      s,
      { type: 'fog.addOperation', sceneId: 's1', operation: makeFogOp('f1') },
      /already exists/,
    );
    rejects(s, {
      type: 'fog.addOperation',
      sceneId: 's1',
      operation: {
        id: 'p',
        mode: 'reveal',
        shape: {
          kind: 'polygon',
          pointsMm: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
        },
      },
    });
    rejects(s, {
      type: 'fog.addOperation',
      sceneId: 's1',
      operation: {
        id: 'c',
        mode: 'reveal',
        shape: { kind: 'circle', centerMm: { x: 0, y: 0 }, radiusMm: 0 },
      },
    });
  });
});

describe('fog.removeOperation', () => {
  it('removes an operation; undo restores it in place', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'fog.removeOperation', sceneId: 's1', operationId: 'f1' }),
    );
    expect(after.scenes['s1']?.fog.operations.map((o) => o.id)).toEqual(['f2']);
  });
  it('rejects an unknown operation', () => {
    rejects(
      makeState(),
      { type: 'fog.removeOperation', sceneId: 's1', operationId: 'x' },
      /unknown fog/,
    );
  });
});

describe('fog.reset', () => {
  it('"reveal all" clears operations, round-trips', () => {
    const after = roundTrip(
      makeState(),
      cmd({ type: 'fog.reset', sceneId: 's1', initial: 'revealed' }),
    );
    expect(after.scenes['s1']?.fog).toEqual({
      enabled: false,
      initial: 'revealed',
      operations: [],
    });
  });
  it('"hide all" clears operations, round-trips', () => {
    const after = roundTrip(makeState(), { type: 'fog.reset', sceneId: 's1', initial: 'hidden' });
    expect(after.scenes['s1']?.fog.operations).toEqual([]);
  });
});

describe('fog.replace', () => {
  it('replaces the whole fog state, round-trips', () => {
    const fog = {
      enabled: false,
      initial: 'revealed' as const,
      operations: [makeFogOp('z', 'hide')],
    };
    const after = roundTrip(makeState(), cmd({ type: 'fog.replace', sceneId: 's1', fog }));
    expect(after.scenes['s1']?.fog).toEqual(fog);
  });
  it('rejects fog with duplicate operation ids', () => {
    rejects(makeState(), {
      type: 'fog.replace',
      sceneId: 's1',
      fog: { enabled: true, initial: 'hidden', operations: [makeFogOp('a'), makeFogOp('a')] },
    });
  });
});

describe('batch', () => {
  it('applies several commands as one undo step', () => {
    const after = roundTrip(
      makeState(),
      cmd({
        type: 'batch',
        label: 'New scene from map',
        commands: [
          { type: 'scene.create', scene: createScene({ id: 's3', name: 'Crypt' }) },
          { type: 'map.add', sceneId: 's3', map: makeMap('crypt') },
          { type: 'grid.update', sceneId: 's3', patch: { type: 'gridless' } },
          { type: 'scene.setActive', sceneId: 's3' },
        ],
      }),
    );
    expect(after.campaign.activeSceneId).toBe('s3');
    expect(after.scenes['s3']?.maps).toHaveLength(1);
  });
  it('nested batches round-trip', () => {
    roundTrip(makeState(), {
      type: 'batch',
      commands: [
        { type: 'batch', commands: [{ type: 'scene.move', sceneId: 's2', toIndex: 0 }] },
        { type: 'fog.reset', sceneId: 's1', initial: 'revealed' },
      ],
    });
  });
  it('is all-or-nothing: a failing sub-command leaves state unchanged and records nothing', () => {
    const state = makeState();
    const history = new History(state);
    expect(() =>
      history.execute({
        type: 'batch',
        commands: [
          { type: 'scene.delete', sceneId: 's2' },
          { type: 'map.remove', sceneId: 's1', mapId: 'missing' },
        ],
      }),
    ).toThrow(CommandError);
    expect(history.state).toBe(state);
    expect(history.canUndo).toBe(false);
  });
  it('rejects an empty batch', () => {
    rejects(makeState(), { type: 'batch', commands: [] });
  });
});

describe('command validation', () => {
  it('rejects unknown command types and junk', () => {
    rejects(makeState(), { type: 'token.teleport' });
    rejects(makeState(), null);
    rejects(makeState(), 'scene.delete');
    rejects(makeState(), { type: 'scene.delete', sceneId: 's2', extra: true });
  });
});

describe('History', () => {
  it('starts empty; undo/redo with nothing to do return false', () => {
    const h = new History(makeState());
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(false);
    expect(h.redo()).toBe(false);
  });

  it('undoes and redoes a sequence of commands in order', () => {
    const initial = makeState();
    const h = new History(initial);
    const snapshots = [clone(initial)];
    const commands: Command[] = [
      { type: 'scene.update', sceneId: 's1', patch: { name: 'A' } },
      { type: 'map.update', sceneId: 's1', mapId: 'm-bg', patch: { opacity: 0.3 } },
      { type: 'scene.delete', sceneId: 's2' },
      { type: 'fog.reset', sceneId: 's1', initial: 'revealed' },
    ];
    for (const c of commands) {
      h.execute(c);
      snapshots.push(clone(h.state));
    }
    for (let i = commands.length - 1; i >= 0; i--) {
      expect(h.undo()).toBe(true);
      expect(h.state).toEqual(snapshots[i]);
    }
    expect(h.canUndo).toBe(false);
    for (let i = 1; i <= commands.length; i++) {
      expect(h.redo()).toBe(true);
      expect(h.state).toEqual(snapshots[i]);
    }
    expect(h.canRedo).toBe(false);
  });

  it('a new command clears the redo stack', () => {
    const h = new History(makeState());
    h.execute({ type: 'scene.setActive', sceneId: 's2' });
    h.undo();
    expect(h.canRedo).toBe(true);
    h.execute({ type: 'campaign.update', patch: { name: 'New' } });
    expect(h.canRedo).toBe(false);
  });

  it('a rejected command changes nothing', () => {
    const h = new History(makeState());
    h.execute({ type: 'scene.setActive', sceneId: 's2' });
    const state = h.state;
    expect(() => h.execute({ type: 'scene.delete', sceneId: 'nope' })).toThrow(CommandError);
    expect(h.state).toBe(state);
    expect(h.undoDepth).toBe(1);
  });

  it('drops the oldest entries beyond the limit', () => {
    const h = new History(makeState(), { limit: 3 });
    for (let i = 0; i < 5; i++) h.execute({ type: 'campaign.update', patch: { name: `N${i}` } });
    expect(h.undoDepth).toBe(3);
    while (h.undo());
    expect(h.state.campaign.name).toBe('N1');
  });

  it('reset replaces the state and clears both stacks', () => {
    const h = new History(makeState());
    h.execute({ type: 'scene.setActive', sceneId: 's2' });
    h.undo();
    const fresh = makeState();
    h.reset(fresh);
    expect(h.state).toBe(fresh);
    expect(h.canUndo || h.canRedo).toBe(false);
  });
});

describe('scene.setFolder', () => {
  const withFolder = () => {
    const s = makeState();
    s.campaign.folders = [{ id: 'f1', name: 'Act 1' }];
    return s;
  };
  it('moves a scene into a folder and out again, round-trips', () => {
    const into = roundTrip(
      withFolder(),
      cmd({ type: 'scene.setFolder', sceneId: 's2', folderId: 'f1' }),
    );
    expect(into.scenes['s2']?.folderId).toBe('f1');
    const out = roundTrip(into, cmd({ type: 'scene.setFolder', sceneId: 's2', folderId: null }));
    expect(out.scenes['s2']?.folderId).toBe(null);
  });
  it('rejects an unknown folder or scene', () => {
    rejects(
      withFolder(),
      { type: 'scene.setFolder', sceneId: 's2', folderId: 'nope' },
      /unknown folder/,
    );
    rejects(
      withFolder(),
      { type: 'scene.setFolder', sceneId: 'x', folderId: 'f1' },
      /unknown scene/,
    );
  });
  it('scene.create rejects a scene in an unknown folder', () => {
    const scene = { ...createScene({ id: 's9', name: 'X' }), folderId: 'nope' };
    rejects(withFolder(), { type: 'scene.create', scene }, /unknown folder/);
  });
});

describe('folder.create / folder.update / folder.delete', () => {
  it('creates folders (end or index), round-trips', () => {
    const a = roundTrip(
      makeState(),
      cmd({ type: 'folder.create', folder: { id: 'f1', name: 'Act 1' } }),
    );
    const b = roundTrip(
      a,
      cmd({ type: 'folder.create', folder: { id: 'f0', name: 'Prologue' }, index: 0 }),
    );
    expect(b.campaign.folders.map((f) => f.id)).toEqual(['f0', 'f1']);
    rejects(b, { type: 'folder.create', folder: { id: 'f1', name: 'Again' } }, /already exists/);
    rejects(
      b,
      { type: 'folder.create', folder: { id: 'f2', name: 'X' }, index: 5 },
      /out of range/,
    );
  });
  it('renames a folder, round-trips', () => {
    const s = makeState();
    s.campaign.folders = [{ id: 'f1', name: 'Act 1' }];
    const after = roundTrip(
      s,
      cmd({ type: 'folder.update', folderId: 'f1', patch: { name: 'Act One' } }),
    );
    expect(after.campaign.folders[0]?.name).toBe('Act One');
    rejects(s, { type: 'folder.update', folderId: 'f1', patch: {} });
    rejects(s, { type: 'folder.update', folderId: 'nope', patch: { name: 'X' } }, /unknown folder/);
  });
  it('deletes an empty folder (restored in place on undo); refuses one with scenes', () => {
    const s = makeState();
    s.campaign.folders = [
      { id: 'f1', name: 'Act 1' },
      { id: 'f2', name: 'Act 2' },
    ];
    const after = roundTrip(s, cmd({ type: 'folder.delete', folderId: 'f1' }));
    expect(after.campaign.folders.map((f) => f.id)).toEqual(['f2']);
    s.scenes['s2'] = { ...s.scenes['s2']!, folderId: 'f1' };
    rejects(s, { type: 'folder.delete', folderId: 'f1' }, /still has scenes/);
    // In a batch with moving its scenes out first, it works (and undoes as one step).
    const batch = roundTrip(
      s,
      cmd({
        type: 'batch',
        commands: [
          { type: 'scene.setFolder', sceneId: 's2', folderId: null },
          { type: 'folder.delete', folderId: 'f1' },
        ],
      }),
    );
    expect(batch.campaign.folders.map((f) => f.id)).toEqual(['f2']);
  });
});

describe('coverage', () => {
  it('every command type has a round-trip test above', () => {
    const all = new Set<string>([
      ...SimpleCommandSchema.options.map((o) => o.shape.type.value),
      'batch',
    ]);
    expect([...tested].sort()).toEqual([...all].sort());
  });
});

describe('History onApply (autosave journal)', () => {
  it('replaying the applied commands on the start state gives the current state', () => {
    const start = makeState();
    const applied: Command[] = [];
    const h = new History(start, { onApply: (c) => applied.push(c) });
    h.execute({ type: 'scene.update', sceneId: 's1', patch: { name: 'A' } });
    h.execute({ type: 'fog.addOperation', sceneId: 's1', operation: makeFogOp('f9') });
    h.undo();
    h.execute({ type: 'scene.update', sceneId: 's2', patch: { name: 'B' } });
    h.undo();
    h.redo();
    let s = start;
    for (const c of applied) s = applyCommand(s, c).state;
    expect(s).toEqual(h.state);
    expect(applied).toHaveLength(6);
  });
});
