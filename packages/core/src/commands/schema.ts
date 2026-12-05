import { z } from 'zod';
import { IdSchema, NameSchema } from '../schema/common';
import { CampaignPatchSchema, SceneFolderSchema } from '../schema/campaign';
import { FogInitialSchema, FogOperationSchema, FogSchema } from '../schema/fog';
import { GridSchema } from '../schema/grid';
import { LayerIdSchema, LayerSettingsSchema } from '../schema/layers';
import { MapItemSchema, MapPatchSchema } from '../schema/map';
import { ScenePatchSchema, SceneSchema } from '../schema/scene';

/** An index into a list; `undefined` means "at the end". */
const IndexSchema = z.number().int().min(0);

/** Requires a patch object to change at least one field. */
function nonEmpty<T extends z.ZodType<Record<string, unknown>>>(schema: T) {
  return schema.refine((p) => Object.values(p).some((v) => v !== undefined), {
    message: 'patch must change at least one field',
  });
}

const commandSchemas = [
  z.strictObject({ type: z.literal('campaign.update'), patch: nonEmpty(CampaignPatchSchema) }),

  z.strictObject({
    type: z.literal('scene.create'),
    scene: SceneSchema,
    index: IndexSchema.optional(),
  }),
  z.strictObject({ type: z.literal('scene.delete'), sceneId: IdSchema }),
  /** A copy of a scene under a new id and name, placed right after the original. */
  z.strictObject({
    type: z.literal('scene.duplicate'),
    sceneId: IdSchema,
    newId: IdSchema,
    name: NameSchema,
  }),
  z.strictObject({
    type: z.literal('scene.update'),
    sceneId: IdSchema,
    patch: nonEmpty(ScenePatchSchema),
  }),
  z.strictObject({ type: z.literal('scene.move'), sceneId: IdSchema, toIndex: IndexSchema }),
  z.strictObject({ type: z.literal('scene.setActive'), sceneId: IdSchema.nullable() }),
  /** Puts a scene into a library folder (null = out of any folder). */
  z.strictObject({
    type: z.literal('scene.setFolder'),
    sceneId: IdSchema,
    folderId: IdSchema.nullable(),
  }),

  z.strictObject({
    type: z.literal('folder.create'),
    folder: SceneFolderSchema,
    index: IndexSchema.optional(),
  }),
  z.strictObject({
    type: z.literal('folder.update'),
    folderId: IdSchema,
    patch: nonEmpty(SceneFolderSchema.omit({ id: true }).partial()),
  }),
  /** Only an empty folder can be deleted (move its scenes out first, in the same batch). */
  z.strictObject({ type: z.literal('folder.delete'), folderId: IdSchema }),

  z.strictObject({
    type: z.literal('grid.update'),
    sceneId: IdSchema,
    patch: nonEmpty(GridSchema.partial()),
  }),

  z.strictObject({
    type: z.literal('layer.update'),
    sceneId: IdSchema,
    layer: LayerIdSchema,
    patch: nonEmpty(LayerSettingsSchema.partial()),
  }),

  z.strictObject({
    type: z.literal('map.add'),
    sceneId: IdSchema,
    map: MapItemSchema,
    index: IndexSchema.optional(),
  }),
  z.strictObject({ type: z.literal('map.remove'), sceneId: IdSchema, mapId: IdSchema }),
  z.strictObject({
    type: z.literal('map.update'),
    sceneId: IdSchema,
    mapId: IdSchema,
    patch: nonEmpty(MapPatchSchema),
  }),
  z.strictObject({
    type: z.literal('map.move'),
    sceneId: IdSchema,
    mapId: IdSchema,
    toIndex: IndexSchema,
  }),

  z.strictObject({ type: z.literal('fog.setEnabled'), sceneId: IdSchema, enabled: z.boolean() }),
  z.strictObject({
    type: z.literal('fog.addOperation'),
    sceneId: IdSchema,
    operation: FogOperationSchema,
    index: IndexSchema.optional(),
  }),
  z.strictObject({
    type: z.literal('fog.removeOperation'),
    sceneId: IdSchema,
    operationId: IdSchema,
  }),
  /** "Hide all" (`hidden`) or "reveal all" (`revealed`): clears every operation. */
  z.strictObject({ type: z.literal('fog.reset'), sceneId: IdSchema, initial: FogInitialSchema }),
  /** Replaces the whole fog state (used to undo `fog.reset`). */
  z.strictObject({ type: z.literal('fog.replace'), sceneId: IdSchema, fog: FogSchema }),
] as const;

export const SimpleCommandSchema = z.discriminatedUnion('type', commandSchemas);
export type SimpleCommand = z.infer<typeof SimpleCommandSchema>;

/** Several commands applied (and undone) as one step. */
export interface BatchCommand {
  type: 'batch';
  label?: string | undefined;
  commands: Command[];
}

export type Command = SimpleCommand | BatchCommand;
export type CommandType = Command['type'];

export const CommandSchema: z.ZodType<Command> = z.lazy(() =>
  z.union([
    SimpleCommandSchema,
    z.strictObject({
      type: z.literal('batch'),
      label: z.string().max(200).optional(),
      commands: z.array(CommandSchema).min(1),
    }),
  ]),
);
