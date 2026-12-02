import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  OUTPUT_CALIBRATION_VERSION,
  OutputCalibrationSchema,
  matchesDisplay,
  type CalibrationDisplay,
  type OutputCalibration,
  type OutputGeometry,
} from '@tabletop/core';

/**
 * Saved output calibration profiles (roadmap 1.4), in `calibration.json` in
 * the app's settings folder. A profile belongs to the projector/TV setup, not
 * to a campaign. The profile last used on a display (matched by name and
 * resolution) is loaded again automatically when that display is chosen.
 *
 * No Electron imports; file access is injected so it is unit-tested.
 */
export interface CalibrationFileIo {
  read(): string | null;
  write(text: string): void;
}

interface CalibrationFile {
  version: 1;
  profiles: OutputCalibration[];
  /** displayKey → id of the profile last used on that display. */
  lastUsed: Record<string, string>;
}

export function calibrationPath(userData: string): string {
  return join(userData, 'calibration.json');
}

export function fileIo(path: string): CalibrationFileIo {
  return {
    read() {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        return null;
      }
    },
    write(text) {
      mkdirSync(dirname(path), { recursive: true });
      // Write then rename, so a crash never leaves a half-written file.
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, text, 'utf8');
      renameSync(tmp, path);
    },
  };
}

export function displayKey(d: CalibrationDisplay): string {
  return `${d.name}|${d.widthPx}x${d.heightPx}`;
}

export class CalibrationStore {
  readonly #io: CalibrationFileIo;
  readonly #newId: () => string;
  #data: CalibrationFile = { version: 1, profiles: [], lastUsed: {} };

  constructor(io: CalibrationFileIo, newId: () => string = () => crypto.randomUUID()) {
    this.#io = io;
    this.#newId = newId;
    this.#load();
  }

  /** Reads the file; broken or unknown entries are skipped, never fatal. */
  #load(): void {
    const text = this.#io.read();
    if (!text) return;
    try {
      const raw = JSON.parse(text) as Partial<CalibrationFile>;
      const profiles = Array.isArray(raw.profiles)
        ? raw.profiles.flatMap((p) => {
            const r = OutputCalibrationSchema.safeParse(p);
            return r.success ? [r.data] : [];
          })
        : [];
      const ids = new Set(profiles.map((p) => p.id));
      const lastUsed: Record<string, string> = {};
      if (raw.lastUsed && typeof raw.lastUsed === 'object') {
        for (const [k, v] of Object.entries(raw.lastUsed)) {
          // '' = the DM chose "no calibration" on that display.
          if (typeof v === 'string' && (v === '' || ids.has(v))) lastUsed[k] = v;
        }
      }
      this.#data = { version: 1, profiles, lastUsed };
    } catch (err) {
      console.error('calibration.json is unreadable; starting without profiles', err);
    }
  }

  #persist(): void {
    try {
      this.#io.write(JSON.stringify(this.#data, null, 2) + '\n');
    } catch (err) {
      console.error('could not save calibration profiles', err);
      throw new Error('The calibration could not be saved to disk.', { cause: err });
    }
  }

  list(): OutputCalibration[] {
    return this.#data.profiles.map((p) => structuredClone(p));
  }

  get(id: string): OutputCalibration | null {
    const p = this.#data.profiles.find((x) => x.id === id);
    return p ? structuredClone(p) : null;
  }

  /**
   * Saves a profile under `name`. A profile with the same name (ignoring case)
   * is replaced; otherwise a new one is created. It becomes the display's profile.
   */
  save(
    input: { name: string; display: CalibrationDisplay | null; geometry: OutputGeometry },
    now: Date = new Date(),
  ): OutputCalibration {
    const name = input.name.trim();
    const existing = this.#data.profiles.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const stamp = now.toISOString();
    const profile = OutputCalibrationSchema.parse({
      version: OUTPUT_CALIBRATION_VERSION,
      id: existing?.id ?? this.#newId(),
      name,
      display: input.display,
      geometry: input.geometry,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    this.#data.profiles = existing
      ? this.#data.profiles.map((p) => (p.id === profile.id ? profile : p))
      : [...this.#data.profiles, profile];
    if (input.display) this.#data.lastUsed[displayKey(input.display)] = profile.id;
    this.#persist();
    return structuredClone(profile);
  }

  delete(id: string): void {
    this.#data.profiles = this.#data.profiles.filter((p) => p.id !== id);
    for (const [k, v] of Object.entries(this.#data.lastUsed)) {
      if (v === id) delete this.#data.lastUsed[k];
    }
    this.#persist();
  }

  /** Use `id` (or no profile) on this display from now on. */
  setForDisplay(display: CalibrationDisplay, id: string | null): void {
    const key = displayKey(display);
    if (id === null) {
      // Remember "none" explicitly so it isn't replaced by a matching profile next time.
      this.#data.lastUsed[key] = '';
    } else {
      if (!this.#data.profiles.some((p) => p.id === id)) throw new Error('no such calibration');
      this.#data.lastUsed[key] = id;
    }
    this.#persist();
  }

  /**
   * The profile to use on a display: the one last used there, else the newest
   * profile made on a display with the same name and resolution, else none.
   */
  forDisplay(display: CalibrationDisplay): OutputCalibration | null {
    const key = displayKey(display);
    if (key in this.#data.lastUsed) {
      const id = this.#data.lastUsed[key];
      return id ? this.get(id) : null;
    }
    const matching = this.#data.profiles
      .filter((p) => matchesDisplay(p.display, display))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return matching[0] ? structuredClone(matching[0]) : null;
  }
}
