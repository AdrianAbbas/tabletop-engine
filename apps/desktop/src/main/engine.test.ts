import {
  createCampaignState,
  createScene,
  PlayerPayloadSchema,
  type PlayerPayload,
} from '@tabletop/core';
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';

const SECRET = 'DM-ONLY-SECRET';

function setup() {
  const engine = new Engine(createCampaignState({ id: 'c', name: 'Campaign' }));
  const received: PlayerPayload[] = [];
  engine.onPlayerPayload((p) => received.push(p));
  const scene = createScene({ id: 's1', name: `${SECRET} name` });
  scene.notes = `${SECRET} notes`;
  engine.execute({ type: 'scene.create', scene });
  engine.execute({ type: 'scene.setActive', sceneId: 's1' });
  return { engine, received };
}

describe('Engine', () => {
  it('starts with an empty published payload', () => {
    const engine = new Engine(createCampaignState({ id: 'c', name: 'C' }));
    expect(engine.playerPayload.scene).toBeNull();
    expect(engine.snapshot().hasUnpublishedChanges).toBe(false);
  });

  it('sends nothing to the players until the DM publishes', () => {
    const { engine, received } = setup();
    expect(received).toHaveLength(0);
    expect(engine.playerPayload.scene).toBeNull();
    expect(engine.snapshot().hasUnpublishedChanges).toBe(true);
  });

  it('publishes a filtered payload without DM-only data', () => {
    const { engine, received } = setup();
    engine.publish();
    expect(received).toHaveLength(1);
    const payload = received[0]!;
    expect(PlayerPayloadSchema.parse(payload)).toEqual(payload);
    expect(payload.scene?.id).toBe('s1');
    expect(JSON.stringify(payload)).not.toContain(SECRET);
    expect(engine.snapshot().hasUnpublishedChanges).toBe(false);
  });

  it('keeps unpublished edits away from the players', () => {
    const { engine, received } = setup();
    engine.publish();
    engine.execute({ type: 'scene.update', sceneId: 's1', patch: { backgroundColor: '#123456' } });
    engine.execute({ type: 'grid.update', sceneId: 's1', patch: { sizeMm: 30 } });
    expect(received).toHaveLength(1);
    expect(engine.playerPayload.scene?.backgroundColor).toBe('#000000');
    expect(engine.playerPayload.scene?.grid.sizeMm).toBe(25.4);
    expect(engine.snapshot().hasUnpublishedChanges).toBe(true);

    // Undo is an edit too: still not sent until published.
    engine.undo();
    expect(received).toHaveLength(1);

    engine.publish();
    expect(received).toHaveLength(2);
    expect(received[1]!.scene?.backgroundColor).toBe('#123456');
    expect(received[1]!.revision).toBeGreaterThan(received[0]!.revision);
  });

  it('rejects invalid commands without changing state', () => {
    const { engine } = setup();
    const before = engine.state;
    expect(() =>
      engine.execute({ type: 'scene.update', sceneId: 's1', patch: { evil: 1 } }),
    ).toThrow();
    expect(() => engine.execute({ type: 'nope' })).toThrow();
    expect(() => engine.execute('scene.delete')).toThrow();
    expect(engine.state).toBe(before);
  });

  it('undo/redo notify the DM', () => {
    const { engine } = setup();
    const snaps: boolean[] = [];
    engine.onDmSnapshot((s) => snaps.push(s.canRedo));
    engine.undo();
    engine.redo();
    expect(snaps).toEqual([true, false]);
  });

  describe('fog (roadmap 1.5)', () => {
    const reveal = (id: string) => ({
      type: 'fog.addOperation',
      sceneId: 's1',
      operation: {
        id,
        mode: 'reveal',
        shape: { kind: 'circle', centerMm: { x: 0, y: 0 }, radiusMm: 30 },
      },
    });

    it('fog changes wait for Publish like every other edit', () => {
      const { engine, received } = setup();
      engine.publish();
      engine.execute(reveal('f1'));
      engine.execute({ type: 'fog.reset', sceneId: 's1', initial: 'revealed' });
      expect(received).toHaveLength(1);
      expect(engine.playerPayload.scene?.fog.operations).toEqual([]);
      expect(engine.playerPayload.scene?.fog.initial).toBe('hidden');
      engine.publish();
      expect(received[1]!.scene?.fog.initial).toBe('revealed');
    });

    it('auto-publish sends fog at once, and only fog', () => {
      const { engine, received } = setup();
      engine.publish();
      // An unrelated edit the DM hasn't published yet…
      engine.execute({ type: 'grid.update', sceneId: 's1', patch: { sizeMm: 30 } });
      expect(engine.setAutoPublishFog(true).autoPublishFog).toBe(true);
      expect(received).toHaveLength(1); // fog unchanged: nothing to send
      engine.execute(reveal('f1'));
      expect(received).toHaveLength(2);
      const p = received[1]!;
      expect(PlayerPayloadSchema.parse(p)).toEqual(p);
      expect(p.scene?.fog.operations.map((o) => o.id)).toEqual(['f1']);
      // …is still not sent.
      expect(p.scene?.grid.sizeMm).toBe(25.4);
      expect(JSON.stringify(p)).not.toContain(SECRET);
      expect(engine.snapshot().hasUnpublishedChanges).toBe(true);
      expect(p.revision).toBeGreaterThan(received[0]!.revision);

      // Undo of a fog stroke is live too; undo of the grid edit isn't fog.
      engine.undo();
      expect(received).toHaveLength(3);
      expect(received[2]!.scene?.fog.operations).toEqual([]);
    });

    it('auto-publish leaves no pending change when fog was the only edit', () => {
      const { engine } = setup();
      engine.publish();
      engine.setAutoPublishFog(true);
      engine.execute(reveal('f1'));
      expect(engine.snapshot().hasUnpublishedChanges).toBe(false);
    });

    it('turning auto-publish on sends fog painted before', () => {
      const { engine, received } = setup();
      engine.publish();
      engine.execute(reveal('f1'));
      expect(received).toHaveLength(1);
      engine.setAutoPublishFog(true);
      expect(received).toHaveLength(2);
      expect(received[1]!.scene?.fog.operations).toHaveLength(1);
    });

    it('never auto-publishes a scene the players are not seeing', () => {
      const { engine, received } = setup();
      engine.setAutoPublishFog(true);
      engine.execute(reveal('f1')); // nothing published yet
      expect(received).toHaveLength(0);
      engine.publish();
      engine.execute({ type: 'scene.create', scene: createScene({ id: 's2', name: 'Next' }) });
      engine.execute({
        type: 'fog.addOperation',
        sceneId: 's2',
        operation: {
          id: 'x',
          mode: 'reveal',
          shape: { kind: 'rect', minMm: { x: 0, y: 0 }, widthMm: 10, heightMm: 10 },
        },
      });
      expect(received).toHaveLength(1);
      expect(received[0]!.scene?.id).toBe('s1');
    });

    it('auto-publish is off by default', () => {
      expect(setup().engine.snapshot().autoPublishFog).toBe(false);
    });
  });
});

describe('Engine preloading and campaign loading (roadmap 1.6)', () => {
  const map = (id: string, extra: object = {}) => ({
    id,
    name: `${SECRET} ${id}`,
    layer: 'map' as const,
    media: 'image' as const,
    asset: `${id}.webp`,
    centerMm: { x: 0, y: 0 },
    widthMm: 100,
    heightMm: 100,
    rotationDeg: 0,
    opacity: 1,
    visible: true,
    loop: false,
    ...extra,
  });

  function threeScenes() {
    const engine = new Engine(createCampaignState({ id: 'c', name: 'C' }));
    for (const id of ['a', 'b', 'c']) {
      engine.execute({ type: 'scene.create', scene: createScene({ id, name: id }) });
      engine.execute({ type: 'map.add', sceneId: id, map: map(`${id}-map`) });
    }
    engine.execute({ type: 'map.add', sceneId: 'b', map: map('b-hidden', { visible: false }) });
    engine.execute({ type: 'scene.setActive', sceneId: 'a' });
    return engine;
  }

  it('tells the player the edited scene and the one after the published one: file ids only', () => {
    const engine = threeScenes();
    // Nothing published: the edited scene (a) and the first scene (a again).
    expect(engine.playerPreload()).toEqual([{ asset: 'a-map.webp', loop: false }]);
    engine.publish();
    // a is on the table: next is b (its hidden map stays out).
    expect(engine.playerPreload()).toEqual([{ asset: 'b-map.webp', loop: false }]);
    engine.execute({ type: 'scene.setActive', sceneId: 'c' });
    expect(engine.playerPreload()).toEqual([
      { asset: 'c-map.webp', loop: false },
      { asset: 'b-map.webp', loop: false },
    ]);
    expect(JSON.stringify(engine.playerPreload())).not.toContain(SECRET);
  });

  it('gives the DM the maps of the neighbouring scenes', () => {
    const engine = threeScenes();
    engine.execute({ type: 'scene.setActive', sceneId: 'b' });
    expect(engine.snapshot().neighbourMedia).toEqual([
      { asset: 'a-map.webp', loop: false },
      { asset: 'c-map.webp', loop: false },
    ]);
  });

  it('loading a campaign clears the players only if they were shown something', () => {
    const engine = threeScenes();
    const received: PlayerPayload[] = [];
    engine.onPlayerPayload((p) => received.push(p));
    engine.load(createCampaignState({ id: 'x', name: 'X' }));
    expect(received).toHaveLength(0);
    expect(engine.playerPayload.revision).toBe(0);

    const other = threeScenes().state;
    engine.load(other);
    engine.publish();
    engine.load(createCampaignState({ id: 'y', name: 'Y' }));
    expect(received.at(-1)).toEqual({ ...engine.playerPayload, scene: null });
    expect(engine.playerPayload.revision).toBe(2);
    expect(engine.snapshot().canUndo).toBe(false);
  });
});
