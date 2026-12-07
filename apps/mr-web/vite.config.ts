/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { lineSeedFonts, preloadLineSeed } from '@moxia/ui/vite';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';
import { uikitFont } from './build/uikit-font/plugin';

export default defineConfig({
  // mkcert last: one local root CA signs every dev origin (mr-web, api, auth), so a headset
  // trusts all of them once the root is installed. React and Tailwind are for the flat
  // pages before mixed reality (ADR 0022). uikitFont generates UIKit's LINE Seed atlas from the
  // UI strings.
  plugins: [
    iwsdkDev(),
    react(),
    tailwindcss(),
    lineSeedFonts(),
    preloadLineSeed(),
    uikitFont(),
    mkcert(),
  ],
  server: { host: '0.0.0.0', port: 8081, strictPort: true, open: false },
  build: {
    outDir: 'dist',
    sourcemap: process.env.NODE_ENV !== 'production',
    target: 'esnext',
    rollupOptions: { input: './index.html' },
  },
  // @drawcall/uikitml otherwise pulls a second three/@pmndrs/uikit graph
  // (its own three vs the app's super-three alias). Duplicate Component classes break
  // instanceof checks → "Only pmndrs/uikit components can be added as children".
  resolve: {
    dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'],
  },
  optimizeDeps: {
    exclude: ['@babylonjs/havok'],
    include: [
      'three',
      '@pmndrs/uikit',
      '@pmndrs/uikit-horizon',
      '@pmndrs/uikit-lucide',
      '@drawcall/uikitml',
    ],
  },
  publicDir: 'public',
  base: './',
});
