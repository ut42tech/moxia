import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

export default defineConfig({
  plugins: [cloudflare(), mkcert()],
  server: { host: true, port: 8788, strictPort: true },
});
