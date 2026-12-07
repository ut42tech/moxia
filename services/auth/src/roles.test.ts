import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { operatorCount, setRole } from './roles';
import { createUser } from './test-tokens';

describe('roles', () => {
  test('setRole changes the stored role', async () => {
    const id = await createUser('user');
    await setRole(env, id, 'operator');
    const row = await env.DB.prepare('select "role" from "user" where "id" = ?')
      .bind(id)
      .first<{ role: string }>();
    expect(row?.role).toBe('operator');
    await setRole(env, id, 'user');
    const back = await env.DB.prepare('select "role" from "user" where "id" = ?')
      .bind(id)
      .first<{ role: string }>();
    expect(back?.role).toBe('user');
  });

  test('operatorCount counts operators', async () => {
    const before = await operatorCount(env.DB);
    const id = await createUser('operator');
    expect(await operatorCount(env.DB)).toBe(before + 1);
    await setRole(env, id, 'user');
    expect(await operatorCount(env.DB)).toBe(before);
  });
});
