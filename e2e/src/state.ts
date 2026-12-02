import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { StoredCredential } from './passkey';

/**
 * Production's test accounts (ADR 0025): their passkeys and the fixed test rooms. The file is
 * a credential, git-ignored and readable only by its owner.
 */
export const STATE_PATH = fileURLToPath(new URL('../.state/production.json', import.meta.url));

const credential = z.object({
  credentialId: z.string().min(1),
  privateKey: z.string().min(1),
  userHandle: z.string(),
  rpId: z.string().min(1),
  signCount: z.number().int().nonnegative(),
}) satisfies z.ZodType<StoredCredential>;

const account = z.object({ email: z.string(), name: z.string(), credential });

const productionState = z.object({
  version: z.literal(1),
  accounts: z.object({ a: account, b: account }),
  rooms: z.object({ first: z.uuid(), second: z.uuid() }),
});

/** What setup has made so far, saved after each step so a failed setup can resume. */
const setupProgress = z.object({
  accounts: z.object({ a: account.optional(), b: account.optional() }),
  rooms: z.object({ first: z.uuid().optional(), second: z.uuid().optional() }),
});

export const PROGRESS_PATH = fileURLToPath(new URL('../.state/setup.json', import.meta.url));

export type Account = z.infer<typeof account>;
export type SetupProgress = z.infer<typeof setupProgress>;
export type ProductionState = z.infer<typeof productionState>;

const NO_STATE = 'no production state — run pnpm e2e:prod:setup';

export async function readState(path = STATE_PATH): Promise<ProductionState> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new Error(NO_STATE);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${NO_STATE} (${path} is not JSON)`);
  }
  const parsed = productionState.safeParse(json);
  if (!parsed.success) throw new Error(`${NO_STATE} (${path} has another shape)`);
  return parsed.data;
}

/** Writes through a temporary file and a rename, so a crash never leaves half a file. */
async function writeJson(value: unknown, path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

export async function writeState(state: ProductionState, path = STATE_PATH): Promise<void> {
  await writeJson(state, path);
}

export async function readProgress(path = PROGRESS_PATH): Promise<SetupProgress> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    return { accounts: {}, rooms: {} };
  }
  return setupProgress.parse(JSON.parse(text));
}

export async function writeProgress(progress: SetupProgress, path = PROGRESS_PATH): Promise<void> {
  await writeJson(progress, path);
}

/** The production state once setup has made everything, else null. */
export function completeState(progress: SetupProgress): ProductionState | null {
  const { a, b } = progress.accounts;
  const { first, second } = progress.rooms;
  if (!a || !b || !first || !second) return null;
  return { version: 1, accounts: { a, b }, rooms: { first, second } };
}

/**
 * The sign count a stored passkey is loaded with: at least the current Unix time in seconds.
 * The server refuses a count that does not grow, so a count saved too low (a run killed
 * before it wrote back) would otherwise fail the next runs. Fits the 32-bit counter until 2106.
 */
export function importedSignCount(stored: number, nowMs: number): number {
  return Math.max(stored, Math.floor(nowMs / 1000));
}

export function withSignCount(
  state: ProductionState,
  key: 'a' | 'b',
  signCount: number,
): ProductionState {
  const account = state.accounts[key];
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: { ...account, credential: { ...account.credential, signCount } },
    },
  };
}
