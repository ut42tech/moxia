import { createAuth } from './auth';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Removes rows that can no longer be used (run daily by the cron trigger): expired
 * verification rows (a passkey challenge holds the raw invite token until it is verified),
 * device codes that expired without being polled again, and rate-limit counters older than
 * any window. Deleted through Better Auth's adapter, which stores the dates.
 */
export async function removeExpired(env: Env, now: Date): Promise<void> {
  const { adapter } = await createAuth(env).$context;
  const before = (field: string, value: Date | number) => [
    { field, operator: 'lt' as const, value },
  ];
  await adapter.deleteMany({ model: 'verification', where: before('expiresAt', now) });
  await adapter.deleteMany({ model: 'deviceCode', where: before('expiresAt', now) });
  await adapter.deleteMany({
    model: 'rateLimit',
    where: before('lastRequest', now.getTime() - DAY_MS),
  });
}
