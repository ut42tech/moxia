import { createAuthClient } from 'better-auth/client';
import { deviceAuthorizationClient } from 'better-auth/client/plugins';

/** The only device client id auth accepts (services/auth `DEVICE_CLIENT_ID`). */
const CLIENT_ID = 'mr-web';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  intervalMs: number;
}

export type TokenPoll =
  | { kind: 'token'; token: string }
  | { kind: 'pending' }
  | { kind: 'slow-down' }
  | { kind: 'denied' }
  | { kind: 'expired' };

/** The user as mr-web knows them: no email address (spec 0003). */
export interface SessionUser {
  id: string;
  name: string;
}

/** The device flow (RFC 8628) and the session, as auth serves them (ADR 0012). */
export interface AuthApi {
  requestCode(): Promise<DeviceCode>;
  pollToken(deviceCode: string): Promise<TokenPoll>;
  /** The session's user, or null when the token is not a session. Throws when auth cannot be reached. */
  getUser(token: string): Promise<SessionUser | null>;
  signOut(token: string): Promise<void>;
}

const POLL_RESULTS: Record<string, TokenPoll> = {
  authorization_pending: { kind: 'pending' },
  slow_down: { kind: 'slow-down' },
  access_denied: { kind: 'denied' },
  expired_token: { kind: 'expired' },
  // The code was used up or is unknown: start over with a new one.
  invalid_grant: { kind: 'expired' },
};

type ClientError = { status: number; error?: string } | null;

/** An error that names the request and the status, never the token. */
function failure(what: string, error: ClientError): Error {
  return new Error(
    `auth ${what} failed: ${error ? `${error.status} ${error.error ?? ''}` : 'no response'}`.trim(),
  );
}

/** Runs a client call; a network failure becomes an Error that does not carry the request. */
async function reach<T>(what: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new Error(`auth ${what} failed: unreachable`);
  }
}

/**
 * Better Auth's client on the auth host, with bearer tokens only. mr-web never uses cookies:
 * in development, account-web's cookie on localhost would otherwise reach auth's port.
 */
export function betterAuthApi(authUrl: string, customFetchImpl?: typeof fetch): AuthApi {
  const client = createAuthClient({
    baseURL: authUrl,
    plugins: [deviceAuthorizationClient()],
    fetchOptions: { credentials: 'omit', ...(customFetchImpl ? { customFetchImpl } : {}) },
  });
  const bearer = (token: string) => ({ auth: { type: 'Bearer' as const, token } });

  return {
    async requestCode() {
      const { data, error } = await reach('device code', () =>
        client.device.code({ client_id: CLIENT_ID }),
      );
      if (error || !data) throw failure('device code', error);
      return {
        deviceCode: data.device_code,
        userCode: data.user_code,
        verificationUri: data.verification_uri,
        expiresAt: Date.now() + data.expires_in * 1000,
        intervalMs: data.interval * 1000,
      };
    },

    async pollToken(deviceCode) {
      const { data, error } = await reach('device token', () =>
        client.device.token({
          grant_type: DEVICE_GRANT,
          device_code: deviceCode,
          client_id: CLIENT_ID,
        }),
      );
      if (data?.access_token) return { kind: 'token', token: data.access_token };
      const result = error?.error ? POLL_RESULTS[error.error] : undefined;
      if (result) return result;
      throw failure('device token', error);
    },

    async getUser(token) {
      const { data, error } = await reach('session', () =>
        client.getSession({ fetchOptions: bearer(token) }),
      );
      if (error) throw failure('session', error);
      return data ? { id: data.user.id, name: data.user.name } : null;
    },

    async signOut(token) {
      const { error } = await reach('sign-out', () =>
        client.signOut({ fetchOptions: bearer(token) }),
      );
      if (error) throw failure('sign-out', error);
    },
  };
}
