import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';

// In development this Worker runs inside api's dev server (see services/api/vite.config.ts).
export default defineConfig({
  plugins: [cloudflare()],
});
