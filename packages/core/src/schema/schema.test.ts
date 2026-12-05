import { describe, expect, it } from 'vitest';
import { makeState } from '../test-fixtures';
import { SCHEMA_VERSION } from './common';
import { CampaignStateSchema, createCampaign, createCampaignState } from './campaign';
import { createDefaultGrid } from './grid';
import {
  SchemaVersionError,
  migrateDocument,
  parseCampaignDocument,
  parseSceneDocument,
  type MigrationRegistry,
} from './migrations';
import { SceneSchema, createScene } from './scene';

describe('defaults', () => {
  it('default grid is 1-inch squares in table-mm', () => {
    expect(createDefaultGrid()).toMatchObject({ type: 'square', sizeMm: 25.4 });
  });

  it('a new scene and campaign are valid and versioned', () => {
    const scene = createScene({ id: 's', name: 'New scene' });
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(scene.schemaVersion).toBe(SCHEMA_VERSION);
    expect(createCampaign({ id: 'c', name: 'C' }).schemaVersion).toBe(SCHEMA_VERSION);
    expect(CampaignStateSchema.safeParse(createCampaignState({ id: 'c', name: 'C' })).success).toBe(
      true,
    );
  });

  it('the fixture state is valid', () => {
    expect(CampaignStateSchema.safeParse(makeState()).success).toBe(true);
  });
});

describe('invariants', () => {
  it('rejects duplicate map ids in a scene', () => {
    const s = makeState().scenes['s1']!;
    const dup = { ...s, maps: [s.maps[0]!, s.maps[0]!] };
    expect(SceneSchema.safeParse(dup).success).toBe(false);
  });

  it('rejects an active scene that is not in the campaign', () => {
    const state = makeState();
    state.campaign.activeSceneId = 'ghost';
    expect(CampaignStateSchema.safeParse(state).success).toBe(false);
  });

  it('rejects scenes that do not match sceneIds', () => {
    const state = makeState();
    state.campaign.sceneIds = ['s1'];
    expect(CampaignStateSchema.safeParse(state).success).toBe(false);
    const state2 = makeState();
    state2.scenes['s2'] = { ...state2.scenes['s2']!, id: 'other' };
    expect(CampaignStateSchema.safeParse(state2).success).toBe(false);
  });

  it('rejects unknown fields (nothing unexpected can ride along)', () => {
    const scene = { ...createScene({ id: 's', name: 'S' }), secret: 'x' };
    expect(SceneSchema.safeParse(scene).success).toBe(false);
  });

  it('survives a JSON round trip unchanged', () => {
    const state = makeState();
    const json = JSON.parse(JSON.stringify(state)) as unknown;
    expect(CampaignStateSchema.parse(json)).toEqual(state);
  });
});

describe('versioned documents', () => {
  it('parses current-version scene and campaign documents', () => {
    const state = makeState();
    const scene = JSON.parse(JSON.stringify(state.scenes['s1']));
    expect(parseSceneDocument(scene)).toEqual(state.scenes['s1']);
    expect(parseCampaignDocument(JSON.parse(JSON.stringify(state.campaign)))).toEqual(
      state.campaign,
    );
  });

  it('refuses documents from a newer app version', () => {
    const scene = { ...createScene({ id: 's', name: 'S' }), schemaVersion: SCHEMA_VERSION + 1 };
    expect(() => parseSceneDocument(scene)).toThrow(SchemaVersionError);
    expect(() => parseSceneDocument(scene)).toThrow(/update the app/);
  });

  it('refuses non-objects and missing versions', () => {
    expect(() => migrateDocument(null, {})).toThrow(SchemaVersionError);
    expect(() => migrateDocument([], {})).toThrow(SchemaVersionError);
    expect(() => migrateDocument({ name: 'x' }, {})).toThrow(/schemaVersion/);
    expect(() => migrateDocument({ schemaVersion: 0 }, {})).toThrow(/schemaVersion/);
  });

  it('runs migrations in order up to the target version', () => {
    const registry: MigrationRegistry = {
      1: (d) => ({ ...d, renamed: d['old'], old: undefined }),
      2: (d) => ({ ...d, added: true }),
    };
    expect(migrateDocument({ schemaVersion: 1, old: 'v' }, registry, 3)).toEqual({
      schemaVersion: 3,
      renamed: 'v',
      old: undefined,
      added: true,
    });
    expect(migrateDocument({ schemaVersion: 2 }, registry, 3)).toEqual({
      schemaVersion: 3,
      added: true,
    });
  });

  it('fails clearly when a migration is missing', () => {
    expect(() => migrateDocument({ schemaVersion: 1 }, {}, 2)).toThrow(
      /no migration from schema version 1/,
    );
  });

  it('rejects invalid content after migration', () => {
    expect(() => parseSceneDocument({ schemaVersion: 1, id: 's' })).toThrow();
  });
});

describe('migration v1 → v2 (step 1.6: scene folders)', () => {
  it('adds folders to a campaign and folderId to a scene', () => {
    const v1Campaign = {
      schemaVersion: 1,
      id: 'c',
      name: 'Old',
      sceneIds: ['s'],
      activeSceneId: 's',
    };
    expect(parseCampaignDocument(v1Campaign)).toMatchObject({ schemaVersion: 2, folders: [] });
    const v1Scene: Record<string, unknown> = { ...createScene({ id: 's', name: 'S' }) };
    delete v1Scene['folderId'];
    const scene = parseSceneDocument({ ...v1Scene, schemaVersion: 1 });
    expect(scene).toMatchObject({ schemaVersion: 2, folderId: null, name: 'S' });
  });
});
