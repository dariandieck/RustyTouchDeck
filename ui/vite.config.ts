import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev mode (`npm run dev`), API calls go to the locally running server.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:8420' },
  },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
