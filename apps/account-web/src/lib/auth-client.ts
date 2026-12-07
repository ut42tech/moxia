import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { deviceAuthorizationClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

// Same origin as auth's /api route (a dev proxy in development), so the default base URL.
export const authClient = createAuthClient({
  plugins: [passkeyClient(), deviceAuthorizationClient()],
});

export type AuthClient = typeof authClient;

/**
 * The client of /sign-in. oauthProviderClient adds the signed `oauth_query` of the page's URL to
 * every POST, which is how a passkey sign-in continues the authorization. The sign-in's response
 * is `{ redirect: true, url }`, and Better Auth's default redirect plugin would navigate on it
 * inside the call, before the session is signed out; so the page does the navigating itself.
 */
export function createSignInClient(fetchOptions?: { customFetchImpl?: typeof fetch }) {
  return createAuthClient({
    plugins: [passkeyClient(), oauthProviderClient()],
    disableDefaultFetchPlugins: true,
    fetchOptions,
  });
}

export const signInClient = createSignInClient();

export type SignInClient = typeof signInClient;
