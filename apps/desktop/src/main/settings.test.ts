import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_SETTINGS,
  loadPlayerSettings,
  savePlayerSettings,
  settingsPath,
} from './settings';

const dirs: string[] = [];
function tmp() {
  const d = mkdtempSync(join(tmpdir(), 'tabletop-settings-'));
  dirs.push(d);
  return settingsPath(d);
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('player display settings', () => {
  it('round-trips the chosen display and simulation flag', () => {
    const file = tmp();
    const s = {
      selected: { id: 42, name: 'Epson', widthPx: 1280, heightPx: 720 },
      simulation: true,
    };
    savePlayerSettings(file, s);
    expect(loadPlayerSettings(file)).toEqual(s);
  });

  it('falls back to defaults for a missing or corrupt file', () => {
    const file = tmp();
    expect(loadPlayerSettings(file)).toEqual(DEFAULT_PLAYER_SETTINGS);
    writeFileSync(file, '{ not json');
    expect(loadPlayerSettings(file)).toEqual(DEFAULT_PLAYER_SETTINGS);
    writeFileSync(file, JSON.stringify({ version: 99 }));
    expect(loadPlayerSettings(file)).toEqual(DEFAULT_PLAYER_SETTINGS);
  });
});
