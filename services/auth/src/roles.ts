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

/**
 * Turns an operator into a user unless they are the last operator. One statement, so two
 * dismissals at the same moment cannot both pass the count: the only hand-written SQL for
 * roles, because the check has to be atomic. `updatedAt` is stored as Better Auth stores
 * dates in D1 (an ISO string). 'already' when the user was not an operator.
 */
export async function dismissOperator(
  db: D1Database,
  userId: string,
): Promise<'dismissed' | 'already' | 'last_operator'> {
  const result = await db
    .prepare(
      `update "user" set "role" = 'user', "updatedAt" = ?
       where "id" = ? and "role" = 'operator'
         and (select count(*) from "user" where "role" = 'operator') > 1`,
    )
    .bind(new Date().toISOString(), userId)
    .run();
  if (result.meta.changes > 0) return 'dismissed';
  const row = await db
    .prepare('select "role" from "user" where "id" = ?')
    .bind(userId)
    .first<{ role: string | null }>();
  return row?.role === 'operator' ? 'last_operator' : 'already';
}
