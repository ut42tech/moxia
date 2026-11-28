import type { passkey } from '@better-auth/passkey';
import { APIError } from 'better-auth/api';
import type { OpenInvite } from './invites';

// Imports packages and types only: scripts/generate-migration.ts loads this file in Node.

/** passkey()'s `registration` option. */
export type PasskeyRegistration = NonNullable<
  NonNullable<Parameters<typeof passkey>[0]>['registration']
>;

/** What registration needs from the invites (InviteStore in the Worker). */
export interface InviteGate {
  findOpen(token: string): Promise<OpenInvite | null>;
  consume(token: string, userId: string): Promise<boolean>;
}

const invalidInvite = () => new APIError('BAD_REQUEST', { message: 'invite is not valid' });

/**
 * passkey()'s `registration` option: no session needed, an open invite required.
 *
 * The invite token is the plugin's `context`. A caller with a session skips `resolveUser`,
 * so `afterVerification` is the gate: it uses up the invite for the passkey's user, or
 * refuses, before the passkey is stored.
 *
 * The plugin keeps `context` (the raw token) in Better Auth's `verification` row with the
 * challenge until that ceremony is verified. An abandoned ceremony leaves the raw token in
 * D1 while the invite is open; only the `invite` table holds just the SHA-256.
 */
export function inviteRegistration(invites: InviteGate): PasskeyRegistration {
  return {
    requireSession: false,
    async resolveUser({ context }) {
      const invite = context ? await invites.findOpen(context) : null;
      if (!invite) throw invalidInvite();
      return { id: invite.userId, name: invite.email, displayName: invite.name };
    },
    async afterVerification({ user, context }) {
      if (!context || !(await invites.consume(context, user.id))) throw invalidInvite();
    },
  };
}

/** For the migration script, which never registers: refuses every invite. */
export const NO_INVITES: InviteGate = {
  findOpen: async () => null,
  consume: async () => false,
};
