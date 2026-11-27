import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';

// Not reached from headsets, so no LAN host and no certificate.
export default defineConfig({
  plugins: [cloudflare()],
  server: { port: 8789, strictPort: true },
});
