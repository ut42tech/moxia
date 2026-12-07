import { type AuthClient, authClient } from './auth-client';

export type SignInOutcome = { ok: true; redirectTo: string } | { ok: false; message: string };

/** What the /sign-in page needs from auth (the console's OAuth sign-in, docs/plans/2026-12-08-console-design.md). */
export interface SignInApi {
  /** The app asking to sign in, from the signed query of the link; null when it is not one. */
  clientName(query: URLSearchParams): string | null;
  /**
   * Signs in with a passkey (the client plugin sends the signed query), takes the redirect the
   * server returns, signs out, and only then resolves. The session exists only to complete the
   * authorization, so it never lingers on this browser.
   */
  signIn(): Promise<SignInOutcome>;
}

const CLIENT_NAMES: Record<string, string> = { console: 'Moxia コンソール' };

function isWebUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

export function createSignInApi(client: AuthClient = authClient): SignInApi {
  async function signOut() {
    try {
      await client.signOut();
    } catch {
      // Nothing to end, or auth unreachable.
    }
  }

  return {
    clientName(query) {
      const clientId = query.get('client_id');
      // Without `sig` the server refuses the sign-in's continuation, so the link is no use.
      if (!query.get('sig') || !clientId) return null;
      return CLIENT_NAMES[clientId] ?? null;
    },

    async signIn() {
      let outcome: SignInOutcome = { ok: false, message: 'サインインできませんでした' };
      try {
        const { data } = await client.signIn.passkey();
        // After a sign-in that carried `oauth_query`, the plugin answers with the
        // authorization's result instead of the session: `{ redirect: true, url }`.
        const url = (data as { url?: unknown } | null)?.url;
        if (isWebUrl(url)) outcome = { ok: true, redirectTo: url };
      } catch {
        // Falls through to the failure.
      }
      await signOut();
      return outcome;
    },
  };
}

export const signInApi = createSignInApi();
