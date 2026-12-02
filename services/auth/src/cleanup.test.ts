import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';
import { removeExpired } from './cleanup';
import worker from './index';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let rows = 0;

/** Rows written through Better Auth's adapter, so dates are stored as Better Auth stores them. */
async function insert(model: 'verification' | 'deviceCode' | 'rateLimit', at: Date) {
  rows += 1;
  const { adapter } = await createAuth(env).$context;
  const data = {
    verification: {
      identifier: `cleanup-${rows}`,
      value: 'x',
      expiresAt: at,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    deviceCode: {
      deviceCode: `cleanup-device-${rows}`,
      userCode: `CLEANUP${rows}`,
      expiresAt: at,
      status: 'pending',
    },
    rateLimit: { key: `cleanup-${rows}`, count: 1, lastRequest: at.getTime() },
  }[model];
  const row = await adapter.create<Record<string, unknown>, { id: string }>({ model, data });
  return row.id;
}

async function exists(model: string, id: string): Promise<boolean> {
  const row = await env.DB.prepare(`select 1 from "${model}" where "id" = ?`).bind(id).first();
  return row !== null;
}

describe('removeExpired', () => {
  test('removes only expired rows', async () => {
    const now = new Date();
    const expired = {
      verification: await insert('verification', new Date(now.getTime() - MINUTE)),
      deviceCode: await insert('deviceCode', new Date(now.getTime() - MINUTE)),
      rateLimit: await insert('rateLimit', new Date(now.getTime() - 2 * DAY)),
    };
    const live = {
      verification: await insert('verification', new Date(now.getTime() + 60 * MINUTE)),
      deviceCode: await insert('deviceCode', new Date(now.getTime() + 60 * MINUTE)),
      rateLimit: await insert('rateLimit', now),
    };

    await removeExpired(env, now);

    for (const [model, id] of Object.entries(expired)) expect(await exists(model, id)).toBe(false);
    for (const [model, id] of Object.entries(live)) expect(await exists(model, id)).toBe(true);
  });

  test('the cron trigger runs the cleanup', async () => {
    const id = await insert('verification', new Date(Date.now() - MINUTE));
    const ctx = createExecutionContext();
    worker.scheduled(createScheduledController(), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(await exists('verification', id)).toBe(false);
  });
});
