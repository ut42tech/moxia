import { fileURLToPath } from 'node:url';
import { lineSeedFonts } from '@moxia/ui/vite';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

export default defineConfig({
  // The router plugin goes before react(): it generates src/routeTree.gen.ts and splits
  // each route's component into its own chunk.
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    lineSeedFonts(),
    mkcert(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 8790,
    strictPort: true,
    // Same origin as in production, where auth's route takes /api/operator/* on the console's
    // host (ADR 0031). secure: false accepts auth's mkcert certificate; dev proxy only.
    proxy: { '/api/operator': { target: 'https://localhost:8788', secure: false } },
  },
});
