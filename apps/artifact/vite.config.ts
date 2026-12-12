import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative paths: the artifact serves index.html and assets/ side by side.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false },
});
