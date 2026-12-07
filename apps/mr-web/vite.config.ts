/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

// Fontsource names its slices by Unicode range: `latin` covers Latin letters and digits, and
// `119` covers kana and Japanese punctuation. The file names carry a build hash, so the preload
// links are written from the emitted bundle. The text on the first screen needs these two; the
// kanji slices load by unicode-range as the page asks for them.
const PRELOADED_FONT_SLICES = /line-seed-jp-(latin|119)-400-normal-[\w-]+\.woff2$/;

function preloadFonts(): Plugin {
  return {
    name: 'moxia:preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        return Object.keys(ctx.bundle ?? {})
          .filter((fileName) => PRELOADED_FONT_SLICES.test(fileName))
          .map((fileName) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
              href: `./${fileName}`,
            },
            injectTo: 'head',
          }));
      },
    },
  };
}

export default defineConfig({
  // mkcert last: one local root CA signs every dev origin (mr-web, api, auth), so a headset
  // trusts all of them once the root is installed. React and Tailwind are for the flat
  // pages before mixed reality (ADR 0022).
  plugins: [iwsdkDev(), react(), tailwindcss(), preloadFonts(), mkcert()],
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
