/**
 * Shared by the operator commands: parses `--url`, reads OPERATOR_TOKEN (never printed) and
 * calls the operator API as the machine.
 */
import { parseArgs } from 'node:util';

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Parses the arguments; `--url` is the auth origin, the local dev server by default. */
export function parseCommand<T extends Record<string, { type: 'string' }>>(
  usage: string,
  extra: T,
): { values: { [K in keyof T]?: string }; url: string } {
  try {
    const { values } = parseArgs({
      options: { ...extra, url: { type: 'string', default: 'https://localhost:8788' } },
      strict: true,
      allowPositionals: false,
    });
    const { url, ...rest } = values as Record<string, string | undefined>;
    return { values: rest as { [K in keyof T]?: string }, url: url ?? 'https://localhost:8788' };
  } catch (error) {
    fail(`${(error as Error).message}\n${usage}`);
  }
}

/** Calls `/api/operator<path>` with the operator token; exits on 401, 503 and network errors. */
export async function operatorCall(
  url: string,
  path: string,
  init: { method: string; body?: unknown },
): Promise<Response> {
  const token = process.env.OPERATOR_TOKEN;
  if (!token) fail('OPERATOR_TOKEN is not set');
  let endpoint: URL;
  try {
    endpoint = new URL(`/api/operator${path}`, url);
  } catch {
    fail(`not a URL: ${url}`);
  }
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: init.method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    fail(`could not reach ${endpoint.origin}: ${cause?.code ?? cause?.message ?? String(error)}`);
  }
  if (res.status === 401) fail('refused: OPERATOR_TOKEN does not match the server');
  if (res.status === 503) {
    fail('refused: the server has no OPERATOR_TOKEN (or one shorter than 32 characters)');
  }
  return res;
}
