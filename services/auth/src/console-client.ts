import type { AuthContext } from 'better-auth';
import { CONSOLE_CLIENT_ID, type AuthSettings } from './auth-options';

/** The console's client row, as this mode's settings want it. */
function consoleClient(settings: Pick<AuthSettings, 'consoleOrigin'>) {
  return {
    name: 'Moxia console',
    redirectUris: [new URL('/callback', settings.consoleOrigin).href],
    // A public client: no secret, PKCE always.
    tokenEndpointAuthMethod: 'none',
    requirePKCE: true,
    grantTypes: ['authorization_code'],
    responseTypes: ['code'],
    scopes: ['openid', 'profile', 'email'],
    applicationType: 'web',
    skipConsent: true,
    disabled: false,
  };
}

/**
 * Creates the console's OAuth client, or brings it up to date: client_id `console`, linked to
 * the operator resource. The plugin cannot create a client with a fixed id, so the rows are
 * written with the adapter (docs/plans/2026-12-08-console-notes.md). Safe to run again.
 */
export async function ensureConsoleClient(
  auth: { $context: Promise<AuthContext> },
  settings: Pick<AuthSettings, 'consoleOrigin' | 'operatorResource'>,
): Promise<void> {
  // Awaiting the context runs the plugins' init, which seeds the operator resource the link
  // below refers to.
  const { adapter } = await auth.$context;
  const now = new Date();
  const client = consoleClient(settings);
  const byClientId = [{ field: 'clientId', value: CONSOLE_CLIENT_ID }];

  const existing = await adapter.findOne({ model: 'oauthClient', where: byClientId });
  if (existing) {
    await adapter.update({
      model: 'oauthClient',
      where: byClientId,
      update: { ...client, updatedAt: now },
    });
  } else {
    await adapter.create({
      model: 'oauthClient',
      data: { ...client, clientId: CONSOLE_CLIENT_ID, createdAt: now, updatedAt: now },
    });
  }

  const link = [...byClientId, { field: 'resourceId', value: settings.operatorResource }];
  if (!(await adapter.findOne({ model: 'oauthClientResource', where: link }))) {
    await adapter.create({
      model: 'oauthClientResource',
      data: { clientId: CONSOLE_CLIENT_ID, resourceId: settings.operatorResource, createdAt: now },
    });
  }
}
