import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Proxies to the local dev build (data folder RustyTouchDeck-dev, port 8421), not an installed release.
// The server speaks HTTPS as soon as cert.pem and key.pem are in its data folder.
const dataDir = process.env.RTD_DATA_DIR ?? join(process.env.APPDATA ?? '', 'RustyTouchDeck-dev');
const https = existsSync(join(dataDir, 'cert.pem')) && existsSync(join(dataDir, 'key.pem'));
// mkcert's certificate isn't trusted by Node, hence `secure: false` (local connection only).
const target = { target: `${https ? 'https' : 'http'}://localhost:8421`, secure: false };

// In dev mode (`npm run dev`), API calls go to the locally running server.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    // The default layout lies outside of ui/ (defaults/layouts).
    fs: { allow: ['..'] },
    proxy: { '/api': target, '/rootCA.crt': target },
  },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
