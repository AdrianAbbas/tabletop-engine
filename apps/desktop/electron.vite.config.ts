import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

const src = (p: string) => resolve(import.meta.dirname, 'src', p);

export default defineConfig({
  main: {
    build: { outDir: 'out/main' },
  },
  preload: {
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        // One self-contained file per window: sandboxed preloads can't load chunks.
        input: { dm: src('preload/dm.ts'), player: src('preload/player.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src',
    plugins: [react()],
    build: {
      outDir: 'out/renderer',
      rollupOptions: {
        input: { dm: src('dm/index.html'), player: src('player/index.html') },
      },
    },
  },
});
