// Builds the real dialog for the browser smoke test, with @forge/bridge swapped for test/browser/fake-bridge.ts.

import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const dialogRoot = fileURLToPath(new URL('../../static/dialog/', import.meta.url));
const fakeBridge = fileURLToPath(new URL('./fake-bridge.ts', import.meta.url));
const outDir = fileURLToPath(new URL('../../.smoke-dist/', import.meta.url));

export default defineConfig({
  root: dialogRoot,
  base: './',
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@forge\/bridge$/, replacement: fakeBridge }],
    dedupe: ['react', 'react-dom', '@codemirror/state', '@codemirror/view', '@codemirror/language'],
  },
  build: { outDir, emptyOutDir: true, target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 4000 },
});
