import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { dismissOperator, operatorCount, setRole } from './roles';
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

  test("dismissOperator's statement matches the schema, and refuses the last operator", async () => {
    // Pins the table and column names the hand-written statement uses.
    const id = await createUser('operator');
    await env.DB.prepare(
      `update "user" set "role" = 'user' where "role" = 'operator' and "id" != ?`,
    )
      .bind(id)
      .run();
    expect(await dismissOperator(env.DB, id)).toBe('last_operator');
    expect(await operatorCount(env.DB)).toBe(1);
    const other = await createUser('operator');
    expect(await dismissOperator(env.DB, other)).toBe('dismissed');
    expect(await dismissOperator(env.DB, other)).toBe('already');
    const row = await env.DB.prepare('select "role", "updatedAt" from "user" where "id" = ?')
      .bind(other)
      .first<{ role: string; updatedAt: string }>();
    expect(row?.role).toBe('user');
    expect(new Date(row!.updatedAt).toISOString()).toBe(row!.updatedAt);
  });
});
