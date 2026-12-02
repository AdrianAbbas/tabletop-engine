import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { PlayerDisplaySettings } from './display-manager';

/**
 * App settings stored in the user's app-data folder (`settings.json`), not in
 * a campaign: they belong to this computer (which display is the projector).
 */
const SavedDisplaySchema = z.object({
  id: z.number(),
  name: z.string(),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
});

const SettingsSchema = z.object({
  version: z.literal(1),
  playerDisplay: SavedDisplaySchema.nullable(),
  simulation: z.boolean(),
});
type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_PLAYER_SETTINGS: PlayerDisplaySettings = { selected: null, simulation: false };

export function settingsPath(userDataDir: string): string {
  return join(userDataDir, 'settings.json');
}

/** Returns defaults if the file is missing or unreadable (never throws). */
export function loadPlayerSettings(file: string): PlayerDisplaySettings {
  try {
    const parsed = SettingsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    return { selected: parsed.playerDisplay, simulation: parsed.simulation };
  } catch {
    return { ...DEFAULT_PLAYER_SETTINGS };
  }
}

/** Atomic write: a crash mid-write leaves the old file intact. */
export function savePlayerSettings(file: string, settings: PlayerDisplaySettings): void {
  const data: Settings = {
    version: 1,
    playerDisplay: settings.selected,
    simulation: settings.simulation,
  };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, file);
}
