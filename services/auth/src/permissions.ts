// The permission model of the operator console, used by Better Auth's admin plugin.
// Packages only: scripts/generate-migration.ts loads auth-options in Node.
import { createAccessControl } from 'better-auth/plugins/access';

export const statements = {
  account: ['list', 'invite'],
  operator: ['appoint', 'dismiss'],
} as const;

export const ac = createAccessControl(statements);

export const roles = {
  operator: ac.newRole({
    account: ['list', 'invite'],
    operator: ['appoint', 'dismiss'],
  }),
  user: ac.newRole({}),
};

export type Permission = {
  account?: ('list' | 'invite')[];
  operator?: ('appoint' | 'dismiss')[];
};
export type Role = keyof typeof roles;
