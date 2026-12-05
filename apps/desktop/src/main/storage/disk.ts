import { randomUUID } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * The file operations campaign storage uses, behind an interface so tests can
 * inject failures at any point ("the power went out here") and check that the
 * campaign on disk is never damaged. `nodeDisk` is the real implementation.
 */
export interface Disk {
  readFile(path: string): Promise<string>;
  /** Writes and flushes a file (not atomic on its own; see `writeAtomic`). */
  writeFileSynced(path: string, data: string | Uint8Array): Promise<void>;
  /** Replaces `to` with `from` in one step (same folder or same drive). */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  exists(path: string): Promise<boolean>;
  /** Flushes a folder's entries (POSIX; a no-op where folders can't be flushed). */
  syncDir(path: string): Promise<void>;
  /** Appends to a file and flushes it. */
  appendSynced(path: string, data: string): Promise<void>;
}

/** Windows antivirus / indexers briefly lock new files: retry a rename a few times. */
async function retry<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= attempts - 1 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw e;
      await new Promise((r) => setTimeout(r, 20 * 2 ** i));
    }
  }
}

export const nodeDisk: Disk = {
  readFile: (p) => fsp.readFile(p, 'utf8'),
  async writeFileSynced(p, data) {
    const h = await fsp.open(p, 'w');
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
  },
  rename: (a, b) => retry(() => fsp.rename(a, b)),
  remove: (p) => retry(() => fsp.rm(p, { recursive: true, force: true })),
  mkdir: async (p) => {
    await fsp.mkdir(p, { recursive: true });
  },
  readdir: async (p) => {
    try {
      return await fsp.readdir(p);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  },
  exists: async (p) => {
    try {
      await fsp.access(p);
      return true;
    } catch {
      return false;
    }
  },
  async syncDir(p) {
    if (process.platform === 'win32') return; // NTFS: rename is journaled; folders can't be opened for flushing
    const h = await fsp.open(p, 'r');
    try {
      await h.sync();
    } catch {
      // Some file systems don't support it; nothing more we can do.
    } finally {
      await h.close();
    }
  },
  async appendSynced(p, data) {
    const h = await fsp.open(p, 'a');
    try {
      await h.appendFile(data);
      await h.datasync();
    } finally {
      await h.close();
    }
  },
};

/**
 * Writes a file so that, whatever happens (crash, power cut), it holds either
 * the old content or the new content, never a mix: write a temporary file
 * next to it, flush it to disk, then rename it over the old one.
 */
export async function writeAtomic(disk: Disk, path: string, data: string): Promise<void> {
  const dir = dirname(path);
  const tmp = join(dir, `.tmp-${randomUUID()}`);
  await disk.writeFileSynced(tmp, data);
  try {
    await disk.rename(tmp, path);
  } catch (e) {
    await disk.remove(tmp).catch(() => {});
    throw e;
  }
  await disk.syncDir(dir);
}
