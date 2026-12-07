import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { deviceAuthorizationClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

// Same origin as auth's /api route (a dev proxy in development), so the default base URL.
// oauthProviderClient adds the signed `oauth_query` of the page's URL to every POST, which is
// how a sign-in on /sign-in continues the authorization.
export const authClient = createAuthClient({
  plugins: [passkeyClient(), deviceAuthorizationClient(), oauthProviderClient()],
});

export type AuthClient = typeof authClient;
