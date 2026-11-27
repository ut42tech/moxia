import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

export default defineConfig({
  plugins: [cloudflare({ inspectorPort: 9231 }), mkcert()],
  // cors: false — the Worker's own CORS (ALLOWED_ORIGINS) is the only one, as in production.
  server: { host: true, port: 8788, strictPort: true, cors: false },
});
