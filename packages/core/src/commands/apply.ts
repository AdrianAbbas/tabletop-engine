import type { CampaignState } from '../schema/campaign';
import type { Scene } from '../schema/scene';
import { CommandSchema, type Command, type SimpleCommand } from './schema';

/** A command was invalid or doesn't fit the current state. State is unchanged. */
export class CommandError extends Error {
  override name = 'CommandError';
}

export interface ApplyResult {
  state: CampaignState;
  /** Applying this to `state` restores the state before the command. */
  inverse: Command;
}

/**
 * Validates `command` and applies it to `state`. Never mutates `state`; the
 * returned state shares unchanged parts with it. Throws `CommandError` if the
 * command is malformed or refers to something that doesn't exist.
 */
export function applyCommand(state: CampaignState, command: unknown): ApplyResult {
  const parsed = CommandSchema.safeParse(command);
  if (!parsed.success) {
    throw new CommandError(`invalid command: ${parsed.error.message}`);
  }
  return applyValid(state, parsed.data);
}

function applyValid(state: CampaignState, cmd: Command): ApplyResult {
  if (cmd.type === 'batch') {
    let current = state;
    const inverses: Command[] = [];
    for (const sub of cmd.commands) {
      const result = applyValid(current, sub);
      current = result.state;
      inverses.unshift(result.inverse);
    }
    return { state: current, inverse: { type: 'batch', label: cmd.label, commands: inverses } };
  }
  return applySimple(state, cmd);
}

// ---------------------------------------------------------------- helpers

function getScene(state: CampaignState, sceneId: string): Scene {
  const scene = state.scenes[sceneId];
  if (!scene) throw new CommandError(`unknown scene "${sceneId}"`);
  return scene;
}

function getFolderIndex(state: CampaignState, folderId: string): number {
  const index = state.campaign.folders.findIndex((f) => f.id === folderId);
  if (index < 0) throw new CommandError(`unknown folder "${folderId}"`);
  return index;
}

function withScene(state: CampaignState, scene: Scene): CampaignState {
  return { ...state, scenes: { ...state.scenes, [scene.id]: scene } };
}

/** Keys of `patch` whose value is defined. */
function definedKeys<T extends object>(patch: Partial<T>): (keyof T)[] {
  return (Object.keys(patch) as (keyof T)[]).filter((k) => patch[k] !== undefined);
}

/** Applies a partial update; returns the new object and the previous values of the changed keys. */
function patchObject<T extends object>(
  obj: T,
  patch: Partial<T>,
): { next: T; previous: Partial<T> } {
  const next = { ...obj };
  const previous: Partial<T> = {};
  for (const key of definedKeys(patch)) {
    previous[key] = obj[key];
    next[key] = patch[key] as T[keyof T];
  }
  return { next, previous };
}

function checkIndex(index: number | undefined, length: number, what: string): number {
  if (index === undefined) return length;
  if (index > length)
    throw new CommandError(`${what} index ${index} is out of range (0–${length})`);
  return index;
}

function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  return [...list.slice(0, index), item, ...list.slice(index)];
}

function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item as T);
  return copy;
}

// ---------------------------------------------------------------- commands

function applySimple(state: CampaignState, cmd: SimpleCommand): ApplyResult {
  switch (cmd.type) {
    case 'campaign.update': {
      const { next, previous } = patchObject(state.campaign, cmd.patch);
      return {
        state: { ...state, campaign: next },
        inverse: { type: 'campaign.update', patch: previous },
      };
    }

    case 'scene.create': {
      const { scene } = cmd;
      if (state.scenes[scene.id]) throw new CommandError(`scene "${scene.id}" already exists`);
      if (scene.folderId !== null) getFolderIndex(state, scene.folderId);
      const index = checkIndex(cmd.index, state.campaign.sceneIds.length, 'scene');
      return {
        state: {
          campaign: {
            ...state.campaign,
            sceneIds: insertAt(state.campaign.sceneIds, index, scene.id),
          },
          scenes: { ...state.scenes, [scene.id]: scene },
        },
        inverse: { type: 'scene.delete', sceneId: scene.id },
      };
    }

    case 'scene.delete': {
      const scene = getScene(state, cmd.sceneId);
      const index = state.campaign.sceneIds.indexOf(cmd.sceneId);
      const wasActive = state.campaign.activeSceneId === cmd.sceneId;
      const scenes = { ...state.scenes };
      delete scenes[cmd.sceneId];
      const create: Command = { type: 'scene.create', scene, index };
      return {
        state: {
          campaign: {
            ...state.campaign,
            sceneIds: state.campaign.sceneIds.filter((id) => id !== cmd.sceneId),
            activeSceneId: wasActive ? null : state.campaign.activeSceneId,
          },
          scenes,
        },
        inverse: wasActive
          ? { type: 'batch', commands: [create, { type: 'scene.setActive', sceneId: cmd.sceneId }] }
          : create,
      };
    }

    case 'scene.duplicate': {
      const scene = getScene(state, cmd.sceneId);
      if (state.scenes[cmd.newId]) throw new CommandError(`scene "${cmd.newId}" already exists`);
      // States are never mutated, so the copy can share the scene's maps, fog etc.
      const copy = { ...scene, id: cmd.newId, name: cmd.name };
      const index = state.campaign.sceneIds.indexOf(cmd.sceneId) + 1;
      return {
        state: {
          campaign: {
            ...state.campaign,
            sceneIds: insertAt(state.campaign.sceneIds, index, copy.id),
          },
          scenes: { ...state.scenes, [copy.id]: copy },
        },
        inverse: { type: 'scene.delete', sceneId: copy.id },
      };
    }

    case 'scene.update': {
      const scene = getScene(state, cmd.sceneId);
      const { next, previous } = patchObject(scene, cmd.patch);
      return {
        state: withScene(state, next),
        inverse: { type: 'scene.update', sceneId: cmd.sceneId, patch: previous },
      };
    }

    case 'scene.move': {
      getScene(state, cmd.sceneId);
      const ids = state.campaign.sceneIds;
      const from = ids.indexOf(cmd.sceneId);
      if (cmd.toIndex >= ids.length) {
        throw new CommandError(`scene index ${cmd.toIndex} is out of range (0–${ids.length - 1})`);
      }
      return {
        state: {
          ...state,
          campaign: { ...state.campaign, sceneIds: moveItem(ids, from, cmd.toIndex) },
        },
        inverse: { type: 'scene.move', sceneId: cmd.sceneId, toIndex: from },
      };
    }

    case 'scene.setActive': {
      if (cmd.sceneId !== null) getScene(state, cmd.sceneId);
      return {
        state: { ...state, campaign: { ...state.campaign, activeSceneId: cmd.sceneId } },
        inverse: { type: 'scene.setActive', sceneId: state.campaign.activeSceneId },
      };
    }

    case 'scene.setFolder': {
      const scene = getScene(state, cmd.sceneId);
      if (cmd.folderId !== null) getFolderIndex(state, cmd.folderId);
      return {
        state: withScene(state, { ...scene, folderId: cmd.folderId }),
        inverse: { type: 'scene.setFolder', sceneId: cmd.sceneId, folderId: scene.folderId },
      };
    }

    case 'folder.create': {
      const { folder } = cmd;
      if (state.campaign.folders.some((f) => f.id === folder.id)) {
        throw new CommandError(`folder "${folder.id}" already exists`);
      }
      const index = checkIndex(cmd.index, state.campaign.folders.length, 'folder');
      return {
        state: {
          ...state,
          campaign: { ...state.campaign, folders: insertAt(state.campaign.folders, index, folder) },
        },
        inverse: { type: 'folder.delete', folderId: folder.id },
      };
    }

    case 'folder.update': {
      const index = getFolderIndex(state, cmd.folderId);
      const folders = [...state.campaign.folders];
      const { next, previous } = patchObject(folders[index]!, cmd.patch);
      folders[index] = next;
      return {
        state: { ...state, campaign: { ...state.campaign, folders } },
        inverse: { type: 'folder.update', folderId: cmd.folderId, patch: previous },
      };
    }

    case 'folder.delete': {
      const index = getFolderIndex(state, cmd.folderId);
      if (Object.values(state.scenes).some((s) => s.folderId === cmd.folderId)) {
        throw new CommandError('the folder still has scenes in it');
      }
      const folder = state.campaign.folders[index]!;
      return {
        state: {
          ...state,
          campaign: {
            ...state.campaign,
            folders: state.campaign.folders.filter((f) => f.id !== cmd.folderId),
          },
        },
        inverse: { type: 'folder.create', folder, index },
      };
    }

    case 'grid.update': {
      const scene = getScene(state, cmd.sceneId);
      const { next, previous } = patchObject(scene.grid, cmd.patch);
      return {
        state: withScene(state, { ...scene, grid: next }),
        inverse: { type: 'grid.update', sceneId: cmd.sceneId, patch: previous },
      };
    }

    case 'layer.update': {
      const scene = getScene(state, cmd.sceneId);
      const { next, previous } = patchObject(scene.layers[cmd.layer], cmd.patch);
      return {
        state: withScene(state, { ...scene, layers: { ...scene.layers, [cmd.layer]: next } }),
        inverse: { type: 'layer.update', sceneId: cmd.sceneId, layer: cmd.layer, patch: previous },
      };
    }

    case 'map.add': {
      const scene = getScene(state, cmd.sceneId);
      if (scene.maps.some((m) => m.id === cmd.map.id)) {
        throw new CommandError(`map "${cmd.map.id}" already exists in scene "${scene.id}"`);
      }
      const index = checkIndex(cmd.index, scene.maps.length, 'map');
      return {
        state: withScene(state, { ...scene, maps: insertAt(scene.maps, index, cmd.map) }),
        inverse: { type: 'map.remove', sceneId: cmd.sceneId, mapId: cmd.map.id },
      };
    }

    case 'map.remove': {
      const scene = getScene(state, cmd.sceneId);
      const index = findMapIndex(scene, cmd.mapId);
      return {
        state: withScene(state, { ...scene, maps: scene.maps.filter((m) => m.id !== cmd.mapId) }),
        inverse: { type: 'map.add', sceneId: cmd.sceneId, map: scene.maps[index]!, index },
      };
    }

    case 'map.update': {
      const scene = getScene(state, cmd.sceneId);
      const index = findMapIndex(scene, cmd.mapId);
      const { next, previous } = patchObject(scene.maps[index]!, cmd.patch);
      const maps = [...scene.maps];
      maps[index] = next;
      return {
        state: withScene(state, { ...scene, maps }),
        inverse: { type: 'map.update', sceneId: cmd.sceneId, mapId: cmd.mapId, patch: previous },
      };
    }

    case 'map.move': {
      const scene = getScene(state, cmd.sceneId);
      const from = findMapIndex(scene, cmd.mapId);
      if (cmd.toIndex >= scene.maps.length) {
        throw new CommandError(
          `map index ${cmd.toIndex} is out of range (0–${scene.maps.length - 1})`,
        );
      }
      return {
        state: withScene(state, { ...scene, maps: moveItem(scene.maps, from, cmd.toIndex) }),
        inverse: { type: 'map.move', sceneId: cmd.sceneId, mapId: cmd.mapId, toIndex: from },
      };
    }

    case 'fog.setEnabled': {
      const scene = getScene(state, cmd.sceneId);
      return {
        state: withScene(state, { ...scene, fog: { ...scene.fog, enabled: cmd.enabled } }),
        inverse: { type: 'fog.setEnabled', sceneId: cmd.sceneId, enabled: scene.fog.enabled },
      };
    }

    case 'fog.addOperation': {
      const scene = getScene(state, cmd.sceneId);
      const ops = scene.fog.operations;
      if (ops.some((op) => op.id === cmd.operation.id)) {
        throw new CommandError(`fog operation "${cmd.operation.id}" already exists`);
      }
      const index = checkIndex(cmd.index, ops.length, 'fog operation');
      return {
        state: withScene(state, {
          ...scene,
          fog: { ...scene.fog, operations: insertAt(ops, index, cmd.operation) },
        }),
        inverse: {
          type: 'fog.removeOperation',
          sceneId: cmd.sceneId,
          operationId: cmd.operation.id,
        },
      };
    }

    case 'fog.removeOperation': {
      const scene = getScene(state, cmd.sceneId);
      const ops = scene.fog.operations;
      const index = ops.findIndex((op) => op.id === cmd.operationId);
      if (index < 0) throw new CommandError(`unknown fog operation "${cmd.operationId}"`);
      return {
        state: withScene(state, {
          ...scene,
          fog: { ...scene.fog, operations: ops.filter((op) => op.id !== cmd.operationId) },
        }),
        inverse: { type: 'fog.addOperation', sceneId: cmd.sceneId, operation: ops[index]!, index },
      };
    }

    case 'fog.reset': {
      const scene = getScene(state, cmd.sceneId);
      return {
        state: withScene(state, {
          ...scene,
          fog: { ...scene.fog, initial: cmd.initial, operations: [] },
        }),
        inverse: { type: 'fog.replace', sceneId: cmd.sceneId, fog: scene.fog },
      };
    }

    case 'fog.replace': {
      const scene = getScene(state, cmd.sceneId);
      return {
        state: withScene(state, { ...scene, fog: cmd.fog }),
        inverse: { type: 'fog.replace', sceneId: cmd.sceneId, fog: scene.fog },
      };
    }
  }
}

function findMapIndex(scene: Scene, mapId: string): number {
  const index = scene.maps.findIndex((m) => m.id === mapId);
  if (index < 0) throw new CommandError(`unknown map "${mapId}" in scene "${scene.id}"`);
  return index;
}
