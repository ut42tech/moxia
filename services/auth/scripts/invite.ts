/**
 * Invites someone: creates their user if needed and prints a single-use link for their first
 * passkey (spec 0003). Run with `pnpm invite --email <address> --name <name> [--url <origin>]`.
 *
 * The operator token comes from OPERATOR_TOKEN in the environment (`.dev.vars` locally). `--url`
 * is the auth Worker's origin, the local dev server by default.
 */
import { parseArgs } from 'node:util';

const usage = 'usage: pnpm invite --email <address> --name <name> [--url <origin>]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

let values: { email?: string; name?: string; url: string };
try {
  ({ values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      url: { type: 'string', default: 'https://localhost:8788' },
    },
    strict: true,
    allowPositionals: false,
  }));
} catch (error) {
  fail(`${(error as Error).message}\n${usage}`);
}

const { email, name, url } = values;
if (email === undefined || name === undefined) fail(usage);
const token = process.env.OPERATOR_TOKEN;
if (!token) fail('OPERATOR_TOKEN is not set');

let endpoint: URL;
try {
  endpoint = new URL('/api/operator/invites', url);
} catch {
  fail(`not a URL: ${url}`);
}

let res: Response;
try {
  res = await fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, name }),
  });
} catch (error) {
  const cause = (error as { cause?: { code?: string; message?: string } }).cause;
  fail(`could not reach ${endpoint.origin}: ${cause?.code ?? cause?.message ?? String(error)}`);
}

switch (res.status) {
  case 201: {
    const { inviteUrl, expiresAt } = (await res.json()) as { inviteUrl: string; expiresAt: string };
    console.log(inviteUrl);
    console.log(`expires ${expiresAt}`);
    break;
  }
  case 400:
    fail('refused: the address or the name is not valid (name: 1–64 characters)');
  case 401:
    fail('refused: OPERATOR_TOKEN does not match the server');
  case 409:
    fail(`refused: ${email} already has a passkey`);
  case 503:
    fail('refused: the server has no OPERATOR_TOKEN (or one shorter than 32 characters)');
  default:
    fail(`unexpected response: ${res.status} ${await res.text()}`);
}
