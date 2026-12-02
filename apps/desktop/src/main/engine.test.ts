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
});
