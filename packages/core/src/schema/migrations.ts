import { SCHEMA_VERSION } from './common';
import { CampaignSchema, type Campaign } from './campaign';
import { SceneSchema, type Scene } from './scene';

/**
 * A migration turns a document of version `n` into version `n + 1`.
 * Registry key = the version it migrates *from*.
 */
export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;
export type MigrationRegistry = Readonly<Record<number, Migration>>;

/**
 * Scene and campaign migrations.
 * v1 → v2 (step 1.6): scene library folders — campaigns get `folders: []`,
 * scenes get `folderId: null`.
 */
export const SCENE_MIGRATIONS: MigrationRegistry = {
  1: (doc) => ({ ...doc, folderId: null }),
};
export const CAMPAIGN_MIGRATIONS: MigrationRegistry = {
  1: (doc) => ({ ...doc, folders: [] }),
};

export class SchemaVersionError extends Error {
  override name = 'SchemaVersionError';
}

/**
 * Brings a parsed JSON document up to `targetVersion` by running migrations
 * in order. Refuses documents written by a newer app version rather than
 * guessing, so they're never silently damaged.
 */
export function migrateDocument(
  input: unknown,
  registry: MigrationRegistry,
  targetVersion: number = SCHEMA_VERSION,
): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new SchemaVersionError('document is not a JSON object');
  }
  let doc = input as Record<string, unknown>;
  const version = doc['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new SchemaVersionError('document has no valid schemaVersion');
  }
  if (version > targetVersion) {
    throw new SchemaVersionError(
      `document is schema version ${version}, but this app only understands up to ${targetVersion}; update the app`,
    );
  }
  for (let v = version; v < targetVersion; v++) {
    const migrate = registry[v];
    if (!migrate) throw new SchemaVersionError(`no migration from schema version ${v}`);
    doc = migrate(doc);
    doc = { ...doc, schemaVersion: v + 1 };
  }
  return doc;
}

/** Migrates and validates a scene document read from disk or IPC. */
export function parseSceneDocument(input: unknown): Scene {
  return SceneSchema.parse(migrateDocument(input, SCENE_MIGRATIONS));
}

/** Migrates and validates a campaign document read from disk or IPC. */
export function parseCampaignDocument(input: unknown): Campaign {
  return CampaignSchema.parse(migrateDocument(input, CAMPAIGN_MIGRATIONS));
}
