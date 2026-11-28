import { authClient } from './auth-client';

export interface InviteApi {
  /** The invitee of an open invite, or null when there is none (404). Throws on network errors and 5xx. */
  lookup(token: string): Promise<{ name: string; email: string } | null>;
  register(token: string): Promise<{ ok: true } | { ok: false; message: string }>;
}

export const inviteApi: InviteApi = {
  async lookup(token) {
    const response = await fetch(`/api/invites/${encodeURIComponent(token)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`invite lookup failed: ${response.status}`);
    const body = (await response.json()) as { name: string; email: string };
    return { name: body.name, email: body.email };
  },

  async register(token) {
    // No `name` (it would only relabel the authenticator entry) and no `createSession`:
    // nothing stays signed in on this browser.
    try {
      const { data, error } = await authClient.passkey.addPasskey({ context: token });
      if (error || !data) return { ok: false, message: error?.message ?? 'no passkey was created' };
      return { ok: true };
    } catch (cause) {
      return { ok: false, message: cause instanceof Error ? cause.message : String(cause) };
    }
  },
};
