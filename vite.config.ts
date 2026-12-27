import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  // Three.js is the bulk of the bundle and is needed on first paint.
  build: { chunkSizeWarningLimit: 1200 },
});
