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
    // shadcn's `@/` imports (components.json); tsconfig.json has the same path.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // localhost only: passkeys in development work only there (ADR 0012).
  server: {
    port: 8789,
    strictPort: true,
    // Same origin as in production, where auth's route takes /api/* on this host (ADR 0018).
    // secure: false accepts auth's mkcert certificate; it applies to this dev proxy only.
    proxy: { '/api': { target: 'https://localhost:8788', secure: false } },
  },
});
