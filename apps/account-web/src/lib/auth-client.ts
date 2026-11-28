import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/react';

// Same origin as auth's /api route (a dev proxy in development), so the default base URL.
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
