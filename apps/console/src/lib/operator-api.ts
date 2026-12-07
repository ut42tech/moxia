// The operator HTTP API on the auth Worker, same origin (`/api/operator/*`). Every call carries
// the console's access token as a bearer. No DOM.

export type Role = 'operator' | 'user';

export type Me = {
  userId: string | null;
  name: string | null;
  permissions: { account?: ('list' | 'invite')[]; operator?: ('appoint' | 'dismiss')[] };
};

export type Account = {
  userId: string;
  name: string;
  email: string;
  createdAt: string;
  state: 'registered' | 'invited' | 'no-invite';
  inviteExpiresAt: string | null;
  role: Role;
};

export type Invited = { userId: string; inviteUrl: string; expiresAt: string; emailed: boolean };

export type OperatorError =
  | 'unauthorized'
  | 'forbidden'
  | 'has-passkey'
  | 'last-operator'
  | 'not-registered'
  | 'not-found'
  | 'invalid'
  | 'failed';

export type Result<T> = { ok: true; value: T } | { ok: false; error: OperatorError };

const BASE = '/api/operator';

function errorOf(status: number, body: unknown): OperatorError {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  const code = (body as { error?: unknown } | null)?.error;
  if (status === 409) {
    if (code === 'has_passkey') return 'has-passkey';
    if (code === 'last_operator') return 'last-operator';
    if (code === 'not_registered') return 'not-registered';
  }
  if (status === 400) return 'invalid';
  return 'failed';
}

export function operatorApi(token: string) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<Result<T>> {
    try {
      const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json: unknown = await response.json().catch(() => null);
      if (!response.ok) return { ok: false, error: errorOf(response.status, json) };
      return { ok: true, value: json as T };
    } catch {
      return { ok: false, error: 'failed' };
    }
  }

  return {
    me: () => call<Me>('GET', '/me'),
    async accounts(): Promise<Result<Account[]>> {
      const result = await call<{ accounts: Account[] }>('GET', '/accounts');
      return result.ok ? { ok: true, value: result.value.accounts } : result;
    },
    invite: (input: { email: string; name: string; sendEmail: boolean }) =>
      call<Invited>('POST', '/invites', input),
    setRole: (userId: string, role: Role) =>
      call<{ userId: string; role: Role }>('PUT', `/accounts/${encodeURIComponent(userId)}/role`, {
        role,
      }),
  };
}

export type OperatorApi = ReturnType<typeof operatorApi>;
