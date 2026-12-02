import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { agentStub } from './stubs';

describe('agentStub', () => {
  test('without the AGENT binding (a bootstrap deploy) it says so', () => {
    expect(() => agentStub({ ...env, AGENT: undefined }, 'wiring')).toThrow(/AGENT/);
  });
});
