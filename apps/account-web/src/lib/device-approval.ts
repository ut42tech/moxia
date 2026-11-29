import { type AuthClient, authClient } from './auth-client';

export type SignInResult =
  | { ok: true; name: string; email: string }
  | { ok: false; reason: 'cancelled' | 'unknown-passkey' | 'failed' };

export type ClaimResult =
  | { ok: true; clientId: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'taken' };

/** What the /device page needs from auth (spec 0003, ADR 0012). */
export interface DeviceApprovalApi {
  /** Ends any session on this browser. Never throws. */
  signOut(): Promise<void>;
  signIn(): Promise<SignInResult>;
  /** GET /device while signed in: binds the code to this account. */
  claim(userCode: string): Promise<ClaimResult>;
  decide(userCode: string, approve: boolean): Promise<boolean>;
}

const CLIENT_NAMES: Record<string, string> = { 'mr-web': 'moxia（ヘッドセット）' };

/** The name shown for a device client id. */
export function clientName(clientId: string): string {
  return CLIENT_NAMES[clientId] ?? clientId;
}

/** 'abcdefgh' or 'ABCD-EFGH' → 'ABCD-EFGH'. */
export function formatUserCode(code: string): string {
  const plain = code.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return plain.length === 8 ? `${plain.slice(0, 4)}-${plain.slice(4)}` : plain;
}

// Chrome and Safari can drop a passkey the relying party no longer knows. Not in TS's DOM lib yet.
type SignalingCredential = {
  signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
};

function forgetPasskey(credentialId: string): void {
  const credential = (globalThis as { PublicKeyCredential?: SignalingCredential })
    .PublicKeyCredential;
  credential?.signalUnknownCredential?.({ rpId: location.hostname, credentialId }).catch(() => {});
}

export function createDeviceApprovalApi(client: AuthClient = authClient): DeviceApprovalApi {
  return {
    async signOut() {
      try {
        await client.signOut();
      } catch {
        // Nothing to end, or auth unreachable: either way no session is used afterwards.
      }
    },

    async signIn() {
      try {
        const result = await client.signIn.passkey({ returnWebAuthnResponse: true });
        if (result.data) {
          const { name, email } = result.data.user;
          return { ok: true, name, email };
        }
        const code = (result.error as { code?: string } | null)?.code;
        if (code === 'PASSKEY_NOT_FOUND') {
          const id = (result as { webauthn?: { response: { id: string } } }).webauthn?.response.id;
          if (id) forgetPasskey(id);
          return { ok: false, reason: 'unknown-passkey' };
        }
        // The plugin reports a refused or cancelled browser prompt as AUTH_CANCELLED or a
        // WebAuthn error code (ERROR_…).
        if (code === 'AUTH_CANCELLED' || code?.startsWith('ERROR_')) {
          return { ok: false, reason: 'cancelled' };
        }
        return { ok: false, reason: 'failed' };
      } catch {
        return { ok: false, reason: 'failed' };
      }
    },

    async claim(userCode) {
      const { data, error } = await client.device({ query: { user_code: userCode } });
      if (error || !data) {
        const kind = (error as { error?: string } | null)?.error;
        return { ok: false, reason: kind === 'expired_token' ? 'expired' : 'invalid' };
      }
      const clientId = (data as { client_id?: string }).client_id;
      if (data.status !== 'pending' || !clientId) return { ok: false, reason: 'taken' };
      return { ok: true, clientId };
    },

    async decide(userCode, approve) {
      const { data, error } = approve
        ? await client.device.approve({ userCode })
        : await client.device.deny({ userCode });
      return !error && data?.success === true;
    },
  };
}

export const deviceApprovalApi = createDeviceApprovalApi();
