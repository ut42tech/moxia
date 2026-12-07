/**
 * Creates or updates the console's OAuth client on the auth Worker (client id `console`, the
 * redirect and the operator resource of that Worker's mode). Safe to run again. Run with
 * `pnpm console-client [--url <origin>]`.
 *
 * The operator token comes from OPERATOR_TOKEN in the environment (`.dev.vars` locally).
 * Better Auth caches this client per isolate (`cachedTrustedClients`), so after changing a
 * production client, an isolate that already ran may keep the old row until a new deploy or
 * a fresh isolate; check the sign-in again afterwards.
 */
import { fail, operatorCall, parseCommand } from './operator-call.ts';

const usage = 'usage: pnpm console-client [--url <origin>]';
const { url } = parseCommand(usage, {});

const res = await operatorCall(url, '/oauth-clients/console', { method: 'PUT' });
if (res.status !== 200) fail(`unexpected response: ${res.status} ${await res.text()}`);
const { clientId, redirectUri, resource } = (await res.json()) as {
  clientId: string;
  redirectUri: string;
  resource: string;
};
console.log(`client ${clientId}`);
console.log(`redirect ${redirectUri}`);
console.log(`resource ${resource}`);
console.log(
  'note: the server caches this client per isolate; after changing production, a new deploy may be needed before sign-in sees it',
);
