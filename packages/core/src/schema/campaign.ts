import { z } from 'zod';
import { IdSchema, NameSchema, SCHEMA_VERSION, type Id } from './common';
import { SceneSchema } from './scene';

/** A folder in the scene library (one level; v2). */
export const SceneFolderSchema = z.strictObject({ id: IdSchema, name: NameSchema });
export type SceneFolder = z.infer<typeof SceneFolderSchema>;

/** `campaign.json`: campaign metadata, scene order and scene folders (roadmap 1.6). */
export const CampaignSchema = z
  .strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: IdSchema,
    name: NameSchema,
    /** Scene ids in library order. */
    sceneIds: z.array(IdSchema),
    /** Scene library folders, in display order (scenes say which folder they are in). */
    folders: z.array(SceneFolderSchema),
    /** Scene currently shown on the table, if any. */
    activeSceneId: IdSchema.nullable(),
  })
  .superRefine((c, ctx) => {
    if (new Set(c.sceneIds).size !== c.sceneIds.length) {
      ctx.addIssue({ code: 'custom', message: 'duplicate scene id in sceneIds' });
    }
    if (new Set(c.folders.map((f) => f.id)).size !== c.folders.length) {
      ctx.addIssue({ code: 'custom', message: 'duplicate folder id' });
    }
    if (c.activeSceneId !== null && !c.sceneIds.includes(c.activeSceneId)) {
      ctx.addIssue({ code: 'custom', message: 'activeSceneId is not in sceneIds' });
    }
  });
export type Campaign = z.infer<typeof CampaignSchema>;

export const CampaignPatchSchema = z.strictObject({ name: NameSchema }).partial();
export type CampaignPatch = z.infer<typeof CampaignPatchSchema>;

/**
 * Everything the engine holds for an open campaign: the campaign document
 * plus every scene, keyed by id. Commands operate on this.
 */
export const CampaignStateSchema = z
  .strictObject({
    campaign: CampaignSchema,
    scenes: z.record(IdSchema, SceneSchema),
  })
  .superRefine((state, ctx) => {
    const keys = Object.keys(state.scenes);
    const ids = new Set(state.campaign.sceneIds);
    if (keys.length !== ids.size || keys.some((k) => !ids.has(k))) {
      ctx.addIssue({ code: 'custom', message: 'scenes do not match campaign.sceneIds' });
    }
    const folders = new Set(state.campaign.folders.map((f) => f.id));
    for (const [key, scene] of Object.entries(state.scenes)) {
      if (scene.folderId !== null && !folders.has(scene.folderId)) {
        ctx.addIssue({ code: 'custom', message: `scene "${key}" is in an unknown folder` });
      }
      if (scene.id !== key) {
        ctx.addIssue({
          code: 'custom',
          message: `scene stored under "${key}" has id "${scene.id}"`,
        });
      }
    }
  });
export type CampaignState = z.infer<typeof CampaignStateSchema>;

export function createCampaign(init: { id: Id; name: string }): Campaign {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: init.id,
    name: init.name,
    sceneIds: [],
    folders: [],
    activeSceneId: null,
  };
}

export function createCampaignState(init: { id: Id; name: string }): CampaignState {
  return { campaign: createCampaign(init), scenes: {} };
}
