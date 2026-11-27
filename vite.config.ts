import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    semi: true,
    ignorePatterns: [
      'docs/diagrams/**',
      '**/worker-configuration.d.ts',
      '.claude/settings.local.json',
    ],
  },
  lint: {
    plugins: ['typescript'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    ignorePatterns: [
      'docs/diagrams/**',
      '**/worker-configuration.d.ts',
      '.claude/settings.local.json',
    ],
  },
});
