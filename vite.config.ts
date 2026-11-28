import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages liefert Projektseiten unter /<repo>/ aus (setzt der Workflow über VITE_BASE).
  base: (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VITE_BASE ?? '/',
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        turnier: resolve(import.meta.dirname, 'turnier.html'),
      },
    },
  },
  test: {
    environment: 'node',
  },
});
