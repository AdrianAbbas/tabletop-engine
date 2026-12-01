import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    build: { outDir: 'out/main' },
  },
  preload: {
    build: {
      outDir: 'out/preload',
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'src/dm',
    plugins: [react()],
    build: {
      outDir: 'out/dm',
      rollupOptions: { input: resolve(import.meta.dirname, 'src/dm/index.html') },
    },
  },
});
