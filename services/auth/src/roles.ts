import { createAuth } from './auth';
import type { Role } from './permissions';

/** Sets the user's role through Better Auth's adapter. */
export async function setRole(env: Env, userId: string, role: Role): Promise<void> {
  const { internalAdapter } = await createAuth(env).$context;
  await internalAdapter.updateUser(userId, { role });
}

/** How many users are operators. */
export async function operatorCount(db: D1Database): Promise<number> {
  const row = await db
    .prepare(`select count(*) as n from "user" where "role" = 'operator'`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
