import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

// Unit tests only; the IWSDK dev plugin in vite.config.ts is not needed for them.
export default defineConfig({
  plugins: [react()],
  test: { environment: 'happy-dom', include: ['src/**/*.test.{ts,tsx}', 'build/**/*.test.ts'] },
});
