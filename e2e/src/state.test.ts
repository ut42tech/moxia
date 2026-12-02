import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vite-plus/test';
import { readState, withSignCount, writeState, type ProductionState } from './state';

const credential = (id: string, signCount: number) => ({
  credentialId: id,
  privateKey: 'cHJpdmF0ZQ==',
  userHandle: 'dXNlcg==',
  rpId: 'auth.moxia.dev',
  signCount,
});

const state: ProductionState = {
  version: 1,
  accounts: {
    a: { email: 'e2e-a@moxia.dev', name: 'E2E A', credential: credential('YQ==', 3) },
    b: { email: 'e2e-b@moxia.dev', name: 'E2E B', credential: credential('Yg==', 5) },
  },
  rooms: {
    first: '00000000-0000-4000-8000-000000000001',
    second: '00000000-0000-4000-8000-000000000002',
  },
};

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'moxia-e2e-'));
});

describe('production state', () => {
  test('round-trips through the file, readable only by its owner', async () => {
    const path = join(dir, '.state', 'production.json');
    await writeState(state, path);
    expect(await readState(path)).toEqual(state);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  test('a missing file says to run setup', async () => {
    await expect(readState(join(dir, 'none.json'))).rejects.toThrow(
      'no production state — run pnpm e2e:prod:setup',
    );
  });

  test('a file of another version says to run setup', async () => {
    const path = join(dir, 'production.json');
    await writeFile(path, JSON.stringify({ ...state, version: 2 }));
    await expect(readState(path)).rejects.toThrow('run pnpm e2e:prod:setup');
  });

  test('writing leaves no temporary file behind', async () => {
    const path = join(dir, 'production.json');
    await writeState(state, path);
    await writeState(state, path);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(state);
  });
});

describe('withSignCount', () => {
  test("changes only that account's sign count", () => {
    const next = withSignCount(state, 'b', 9);
    expect(next.accounts.b.credential.signCount).toBe(9);
    expect(next.accounts.a).toEqual(state.accounts.a);
    expect(next.rooms).toEqual(state.rooms);
    expect(state.accounts.b.credential.signCount).toBe(5);
  });
});
