import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { AuthApi, DeviceCode, TokenPoll } from './auth-api';
import { DeviceSession, TOKEN_KEY } from './device-session';

const user = { id: 'u', name: 'A' };

let codes = 0;
function code(overrides: Partial<DeviceCode> = {}): DeviceCode {
  codes += 1;
  return {
    deviceCode: `dc${codes}`,
    userCode: `CODE000${codes}`,
    verificationUri: 'https://auth.test/device',
    expiresAt: Date.now() + 30 * 60_000,
    intervalMs: 5000,
    ...overrides,
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function fakeApi() {
  return {
    requestCode: vi.fn<AuthApi['requestCode']>(async () => code()),
    pollToken: vi.fn<AuthApi['pollToken']>(async (): Promise<TokenPoll> => ({ kind: 'pending' })),
    getUser: vi.fn<AuthApi['getUser']>(async () => user),
    signOut: vi.fn<AuthApi['signOut']>(async () => {}),
  };
}

/** Lets pending promises settle and timers due by then fire. */
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

let sessions: DeviceSession[] = [];
function startSession(api: ReturnType<typeof fakeApi>, storage = memoryStorage()) {
  const session = new DeviceSession(api, storage);
  sessions.push(session);
  session.start();
  return { session, storage };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  codes = 0;
});

afterEach(() => {
  for (const s of sessions) s.dispose();
  sessions = [];
  vi.useRealTimers();
});

describe('DeviceSession', () => {
  test('without a stored token, shows a code and polls at its interval', async () => {
    const api = fakeApi();
    const { session } = startSession(api);
    await advance();
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0001' },
      notice: null,
    });
    expect(api.pollToken).not.toHaveBeenCalled();
    await advance(4999);
    expect(api.pollToken).not.toHaveBeenCalled();
    await advance(1);
    expect(api.pollToken).toHaveBeenCalledWith('dc1');
  });

  test('a valid stored token signs in without asking for a code', async () => {
    const api = fakeApi();
    const { session } = startSession(api, memoryStorage({ [TOKEN_KEY]: 'tok' }));
    expect(session.getState()).toEqual({ kind: 'checking' });
    await advance();
    expect(session.getState()).toEqual({ kind: 'signed-in', user });
    expect(api.getUser).toHaveBeenCalledWith('tok');
    expect(api.requestCode).not.toHaveBeenCalled();
    expect(session.token()).toBe('tok');
  });

  test('a stored token that is no session is removed, then a code is shown', async () => {
    const api = fakeApi();
    api.getUser.mockResolvedValueOnce(null);
    const { session, storage } = startSession(api, memoryStorage({ [TOKEN_KEY]: 'old' }));
    await advance();
    expect(storage.getItem(TOKEN_KEY)).toBeNull();
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0001' },
    });
  });

  test('a stored token that cannot be checked is kept, and checked again', async () => {
    const api = fakeApi();
    api.getUser.mockRejectedValueOnce(new Error('auth session failed: unreachable'));
    const { session, storage } = startSession(api, memoryStorage({ [TOKEN_KEY]: 'tok' }));
    await advance();
    expect(session.getState()).toEqual({ kind: 'unreachable' });
    expect(storage.getItem(TOKEN_KEY)).toBe('tok');
    expect(api.requestCode).not.toHaveBeenCalled();
    await advance(5000);
    expect(session.getState()).toEqual({ kind: 'signed-in', user });
  });

  test('pending keeps polling', async () => {
    const api = fakeApi();
    startSession(api);
    await advance(5000 * 3);
    expect(api.pollToken).toHaveBeenCalledTimes(3);
  });

  test('slow_down adds five seconds to the interval', async () => {
    const api = fakeApi();
    api.pollToken.mockResolvedValueOnce({ kind: 'slow-down' });
    startSession(api);
    await advance(5000);
    expect(api.pollToken).toHaveBeenCalledTimes(1);
    await advance(9999);
    expect(api.pollToken).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.pollToken).toHaveBeenCalledTimes(2);
  });

  test('denied shows a new code with the denied notice', async () => {
    const api = fakeApi();
    api.pollToken.mockResolvedValueOnce({ kind: 'denied' });
    const { session } = startSession(api);
    await advance(5000);
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0002' },
      notice: 'denied',
    });
  });

  test('expired shows a new code with the expired notice', async () => {
    const api = fakeApi();
    api.pollToken.mockResolvedValueOnce({ kind: 'expired' });
    const { session } = startSession(api);
    await advance(5000);
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0002' },
      notice: 'expired',
    });
  });

  test('a code past its expiry is replaced without polling it', async () => {
    const api = fakeApi();
    api.requestCode.mockResolvedValueOnce(code({ expiresAt: Date.now() + 3000 }));
    const { session } = startSession(api);
    await advance(5000);
    expect(api.pollToken).not.toHaveBeenCalled();
    expect(session.getState()).toMatchObject({ code: { userCode: 'CODE0002' }, notice: 'expired' });
  });

  test('a poll that fails keeps the code and tries again', async () => {
    const api = fakeApi();
    api.pollToken.mockRejectedValueOnce(new Error('auth device token failed: unreachable'));
    const { session } = startSession(api);
    await advance(5000);
    expect(session.getState()).toMatchObject({
      code: { userCode: 'CODE0001' },
      notice: 'unreachable',
    });
    await advance(5000);
    expect(api.pollToken).toHaveBeenCalledTimes(2);
    expect(session.getState()).toMatchObject({ code: { userCode: 'CODE0001' }, notice: null });
  });

  test('a code request that fails is retried after five seconds', async () => {
    const api = fakeApi();
    api.requestCode.mockRejectedValueOnce(new Error('auth device code failed: unreachable'));
    const { session } = startSession(api);
    await advance();
    expect(session.getState()).toEqual({ kind: 'signed-out', code: null, notice: 'unreachable' });
    await advance(5000);
    expect(session.getState()).toMatchObject({ code: { userCode: 'CODE0001' }, notice: null });
  });

  test('a token is stored and the user is shown', async () => {
    const api = fakeApi();
    api.pollToken.mockResolvedValueOnce({ kind: 'token', token: 'new' });
    const { session, storage } = startSession(api);
    await advance(5000);
    expect(storage.getItem(TOKEN_KEY)).toBe('new');
    expect(session.token()).toBe('new');
    expect(api.getUser).toHaveBeenCalledWith('new');
    expect(session.getState()).toEqual({ kind: 'signed-in', user });
    await advance(20_000);
    expect(api.pollToken).toHaveBeenCalledTimes(1);
  });

  test('sign-out forgets the token even when the request fails', async () => {
    const api = fakeApi();
    api.signOut.mockRejectedValueOnce(new Error('auth sign-out failed: unreachable'));
    const { session, storage } = startSession(api, memoryStorage({ [TOKEN_KEY]: 'tok' }));
    await advance();
    await session.signOut();
    expect(api.signOut).toHaveBeenCalledWith('tok');
    expect(storage.getItem(TOKEN_KEY)).toBeNull();
    expect(session.token()).toBeNull();
    await advance();
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0001' },
    });
  });

  // A code claimed by the wrong account on the approval page can never be approved by
  // another, so the headset must be able to drop it.
  test('renewCode drops the current code and shows a new one', async () => {
    const api = fakeApi();
    const { session } = startSession(api);
    await advance();
    session.renewCode();
    await advance();
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0002' },
      notice: null,
    });
    await advance(5000);
    expect(api.pollToken).toHaveBeenCalledTimes(1);
    expect(api.pollToken).toHaveBeenCalledWith('dc2');
  });

  test('renewCode does nothing while signed in', async () => {
    const api = fakeApi();
    const { session } = startSession(api, memoryStorage({ [TOKEN_KEY]: 'tok' }));
    await advance();
    session.renewCode();
    await advance();
    expect(session.getState()).toEqual({ kind: 'signed-in', user });
    expect(api.requestCode).not.toHaveBeenCalled();
  });

  test('while the new token is checked, the code cannot be renewed', async () => {
    const api = fakeApi();
    api.pollToken.mockResolvedValueOnce({ kind: 'token', token: 'new' });
    let finish: (u: typeof user) => void = () => {};
    api.getUser.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { session, storage } = startSession(api);
    await advance(5000);
    expect(session.getState()).toEqual({ kind: 'checking' });
    session.renewCode();
    finish(user);
    await advance();
    expect(session.getState()).toEqual({ kind: 'signed-in', user });
    expect(storage.getItem(TOKEN_KEY)).toBe('new');
    expect(api.requestCode).toHaveBeenCalledTimes(1);
  });

  test('a token that arrives after renewCode is signed out, not kept', async () => {
    const api = fakeApi();
    let finish: (poll: TokenPoll) => void = () => {};
    api.pollToken.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { session, storage } = startSession(api);
    await advance(5000);
    session.renewCode();
    finish({ kind: 'token', token: 'late' });
    await advance();
    expect(storage.getItem(TOKEN_KEY)).toBeNull();
    expect(api.signOut).toHaveBeenCalledWith('late');
    expect(session.getState()).toMatchObject({
      kind: 'signed-out',
      code: { userCode: 'CODE0002' },
    });
  });

  test('dispose stops polling', async () => {
    const api = fakeApi();
    const { session } = startSession(api);
    await advance();
    session.dispose();
    await advance(60_000);
    expect(api.pollToken).not.toHaveBeenCalled();
  });

  test('start twice does not start two flows', async () => {
    const api = fakeApi();
    const { session } = startSession(api);
    session.start();
    await advance(5000);
    expect(api.requestCode).toHaveBeenCalledTimes(1);
    expect(api.pollToken).toHaveBeenCalledTimes(1);
  });

  test('listeners hear every change', async () => {
    const api = fakeApi();
    const session = new DeviceSession(api, memoryStorage());
    sessions.push(session);
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    session.start();
    await advance();
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    listener.mockClear();
    api.pollToken.mockResolvedValueOnce({ kind: 'denied' });
    await advance(5000);
    expect(listener).not.toHaveBeenCalled();
  });
});
