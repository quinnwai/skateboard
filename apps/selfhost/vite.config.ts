import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run dev` proxies the API to `wrangler dev` on 8787.
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.IS_PREACT': JSON.stringify('false') },
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 4000 },
});
