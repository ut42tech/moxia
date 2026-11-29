import type { AuthApi, DeviceCode, SessionUser } from './auth-api';

/** Where the session token is kept, so the headset stays signed in (spec 0003). */
export const TOKEN_KEY = 'moxia.sessionToken';
/** Wait before trying again when auth cannot be reached. */
export const RETRY_MS = 5000;
/** Added to the polling interval on `slow_down` (RFC 8628, section 3.5). */
const SLOW_DOWN_MS = 5000;

export type SignInState =
  | { kind: 'checking' }
  /** A stored token could not be checked; retrying. */
  | { kind: 'unreachable' }
  | {
      kind: 'signed-out';
      code: DeviceCode | null;
      notice: 'denied' | 'expired' | 'unreachable' | null;
    }
  | { kind: 'signed-in'; user: SessionUser };

type Notice = Extract<SignInState, { kind: 'signed-out' }>['notice'];
type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * mr-web's sign-in: restores the stored session token, or runs the device flow (RFC 8628)
 * until someone approves the code on another device. No DOM: pages read it through
 * `subscribe` and `getState`.
 */
export class DeviceSession {
  private state: SignInState = { kind: 'checking' };
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  /** Bumped when the flow is restarted or stopped, so stale async work does nothing. */
  private run = 0;

  constructor(
    private readonly api: AuthApi,
    private readonly storage: TokenStorage,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): SignInState => this.state;

  /** The bearer token for api (step 4), or null. */
  token(): string | null {
    return this.storage.getItem(TOKEN_KEY);
  }

  /** Restores the stored token, or starts the device flow. Calling it again does nothing. */
  start(): void {
    if (this.started) return;
    this.started = true;
    void this.restore(this.run);
  }

  /** Drops the shown code and requests a new one (signed out only). */
  renewCode(): void {
    if (this.state.kind !== 'signed-out') return;
    void this.newCode(this.restart(), null);
  }

  /** Forgets the token even when auth cannot be told, then shows a new code. */
  async signOut(): Promise<void> {
    const token = this.token();
    const run = this.restart();
    this.storage.removeItem(TOKEN_KEY);
    this.set({ kind: 'signed-out', code: null, notice: null });
    if (token) {
      try {
        await this.api.signOut(token);
      } catch {
        // The server session lives on until it expires, but nothing holds its token.
      }
    }
    void this.newCode(run, null);
  }

  /** Stops polling and retries. */
  dispose(): void {
    this.restart();
  }

  private restart(): number {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.run += 1;
    return this.run;
  }

  private set(state: SignInState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private later(run: number, ms: number, next: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (run === this.run) next();
    }, ms);
  }

  private async restore(run: number): Promise<void> {
    const token = this.token();
    if (!token) return this.newCode(run, null);
    await this.signInWith(run, token);
  }

  /** Checks a token with auth; keeps it when auth cannot be reached. */
  private async signInWith(run: number, token: string): Promise<void> {
    let user: SessionUser | null;
    try {
      user = await this.api.getUser(token);
    } catch {
      if (run !== this.run) return;
      this.set({ kind: 'unreachable' });
      this.later(run, RETRY_MS, () => void this.signInWith(run, token));
      return;
    }
    if (run !== this.run) return;
    if (user) {
      this.set({ kind: 'signed-in', user });
      return;
    }
    this.storage.removeItem(TOKEN_KEY);
    await this.newCode(run, null);
  }

  private async newCode(run: number, notice: Notice): Promise<void> {
    let code: DeviceCode;
    try {
      code = await this.api.requestCode();
    } catch {
      if (run !== this.run) return;
      this.set({ kind: 'signed-out', code: null, notice: 'unreachable' });
      this.later(run, RETRY_MS, () => void this.newCode(run, notice));
      return;
    }
    if (run !== this.run) return;
    this.set({ kind: 'signed-out', code, notice });
    this.poll(run, code, code.intervalMs, notice);
  }

  private poll(run: number, code: DeviceCode, intervalMs: number, notice: Notice): void {
    this.later(run, intervalMs, () => void this.pollOnce(run, code, intervalMs, notice));
  }

  private async pollOnce(
    run: number,
    code: DeviceCode,
    intervalMs: number,
    notice: Notice,
  ): Promise<void> {
    if (Date.now() >= code.expiresAt) return this.newCode(run, 'expired');
    let result;
    try {
      result = await this.api.pollToken(code.deviceCode);
    } catch {
      if (run !== this.run) return;
      this.set({ kind: 'signed-out', code, notice: 'unreachable' });
      this.poll(run, code, intervalMs, notice);
      return;
    }
    if (run !== this.run) {
      // Approved just as the code was dropped: end that session rather than leave it unheld.
      if (result.kind === 'token') void this.api.signOut(result.token).catch(() => {});
      return;
    }
    // Reached auth again: show the code's own notice, not "unreachable".
    if (this.state.kind === 'signed-out' && this.state.notice !== notice) {
      this.set({ kind: 'signed-out', code, notice });
    }
    switch (result.kind) {
      case 'pending':
        return this.poll(run, code, intervalMs, notice);
      case 'slow-down':
        return this.poll(run, code, intervalMs + SLOW_DOWN_MS, notice);
      case 'denied':
        return this.newCode(run, 'denied');
      case 'expired':
        return this.newCode(run, 'expired');
      case 'token':
        this.storage.setItem(TOKEN_KEY, result.token);
        // No longer signed out: the code is used up and cannot be renewed.
        this.set({ kind: 'checking' });
        return this.signInWith(run, result.token);
    }
  }
}
