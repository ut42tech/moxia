import { describe, expect, it } from 'vite-plus/test';
import config from '../cloudflare.config';

describe('cloudflare.config', () => {
  it('serves index.html for unknown paths, so the client router handles them', () => {
    expect(config.worker?.assets?.notFoundHandling).toBe('single-page-application');
  });

  it('takes every path on the auth host (auth keeps its more specific /api/* route)', () => {
    expect(config.worker?.triggers).toEqual([
      expect.objectContaining({ pattern: 'moxia-auth.ut42tech.com/*', zone: 'ut42tech.com' }),
    ]);
  });
});
