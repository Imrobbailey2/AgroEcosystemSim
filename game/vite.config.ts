/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base: './' gives relative asset URLs, so the same build works on
// GitHub Pages (/AgroEcosystemSim/) and later inside a SCORM zip in Canvas.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: {
    outDir: 'dist',
    sourcemap: true,
    // The county map pack (about 1 MB) is its own chunk, loaded when the map opens.
    chunkSizeWarningLimit: 1500,
  },
  server: {
    // The map pack lives in data/packs/ at the repository root, outside game/.
    fs: { allow: ['..'] },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
});
