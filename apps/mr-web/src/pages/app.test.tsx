import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { MixedRealityEntry } from '../scene/mixed-reality-entry';
import { SummaryControl } from '../scene/scene-controls';
import { AgentOutputs } from '../room/agent-outputs';
import type { DeviceCode } from '../session/auth-api';
import type { SignInState } from '../session/device-session';
import { App, type AppSession } from './app';
import type { RoomsApi } from './rooms-api';
import { Gallery } from '../room/gallery';
import { Panels } from '../room/panels';
import { ImagesControl } from '../scene/images-control';

afterEach(cleanup);

const code: DeviceCode = {
  deviceCode: 'dc',
  userCode: 'ABCDEFGH',
  verificationUri: 'https://auth.moxia.dev/device',
  expiresAt: Date.now() + 60_000,
  intervalMs: 5000,
};

/** A session whose state the test sets. */
function fakeSession(initial: SignInState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const session: AppSession & { set(next: SignInState): void } = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    signOut: vi.fn(async () => {}),
    renewCode: vi.fn(),
    set(next) {
      state = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
  return session;
}

const room = { id: 'r1', title: '研究室', createdAt: 1, lastActiveAt: 1 };

const rooms: RoomsApi = {
  list: async () => [room],
  get: async (id) => (id === room.id ? room : null),
  create: async () => room,
  rename: async () => room,
};

/** Images with nothing in them, for pages that do not look at them. */
const idleImages = () =>
  new ImagesControl(
    {
      gallery: new Gallery({ roomId: 'r', roomTitle: null }),
      panels: new Panels(),
      requestImage: () => false,
      shareImage: () => {},
      deletePanel: () => {},
      freshHeads: () => new Map(),
      onChange: () => () => {},
    },
    { page: async () => ({ images: [], next: null }), image: async () => new Blob() },
    () => null,
  );

function renderApp(state: SignInState, roomId: string | null = null, api: RoomsApi = rooms) {
  const session = fakeSession(state);
  const startScene = vi.fn(async (_container: HTMLDivElement, _room: unknown) => ({
    entry: new MixedRealityEntry(true, () => {}),
    summary: new SummaryControl(
      { outputs: new AgentOutputs(), requestSummary: () => false, onChange: () => () => {} },
      () => false,
    ),
    images: idleImages(),
  }));
  const onRoomChange = vi.fn((_id: string | null) => {});
  render(
    <App
      session={session}
      rooms={api}
      roomId={roomId}
      onRoomChange={onRoomChange}
      startScene={startScene}
      onLeave={() => {}}
    />,
  );
  return { session, startScene, onRoomChange };
}

describe('App', () => {
  // With the scheme: a bare host is opened as http, which the dev servers do not answer.
  test('signed out shows the code and the full address', () => {
    renderApp({ kind: 'signed-out', code, notice: null });
    expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
    expect(screen.getByText('https://auth.moxia.dev/device')).toBeTruthy();
  });

  test.each([
    ['denied', '承認が拒否されました'],
    ['expired', 'コードの期限が切れました'],
    ['unreachable', 'サーバーに接続できません'],
  ] as const)('shows the %s notice', (notice, text) => {
    renderApp({ kind: 'signed-out', code, notice });
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  });

  test('新しいコードを表示 renews the code', async () => {
    const { session } = renderApp({ kind: 'signed-out', code, notice: null });
    await userEvent.click(screen.getByRole('button', { name: '新しいコードを表示' }));
    expect(session.renewCode).toHaveBeenCalledTimes(1);
  });

  test('while there is no code yet it says so', () => {
    renderApp({ kind: 'signed-out', code: null, notice: null });
    expect(screen.getByText('コードを準備しています…')).toBeTruthy();
  });

  test('signed in shows the name and not the email', async () => {
    renderApp({ kind: 'signed-in', user: { id: 'u', name: 'A' } });
    await screen.findByRole('button', { name: '研究室' });
    expect(screen.getByText(/A としてサインインしています/)).toBeTruthy();
    expect(screen.queryByText(/@/)).toBeNull();
  });

  test('sign-out calls the session', async () => {
    const { session } = renderApp({ kind: 'signed-in', user: { id: 'u', name: 'A' } });
    await screen.findByRole('button', { name: '研究室' });
    await userEvent.click(screen.getByRole('button', { name: 'サインアウト' }));
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });

  test('the scene starts with the room picked from the list', async () => {
    const { startScene } = renderApp({ kind: 'signed-in', user: { id: 'u', name: 'A' } });
    expect(startScene).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '続ける' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: '研究室' }));
    expect(startScene).toHaveBeenCalledTimes(1);
    expect(startScene.mock.calls[0][1]).toEqual(room);
    expect(screen.queryByRole('button', { name: 'サインアウト' })).toBeNull();
  });

  test('a picked room is put in the address, so a reload opens it again', async () => {
    const { onRoomChange } = renderApp({ kind: 'signed-in', user: { id: 'u', name: 'A' } });
    await userEvent.click(await screen.findByRole('button', { name: '研究室' }));
    expect(onRoomChange).toHaveBeenCalledWith('r1');
  });

  test('a room in the address opens once signed in, without the list', async () => {
    const { session, startScene } = renderApp({ kind: 'checking' }, 'r1');
    expect(startScene).not.toHaveBeenCalled();
    session.set({ kind: 'signed-in', user: { id: 'u', name: 'A' } });
    await vi.waitFor(() => expect(startScene).toHaveBeenCalledTimes(1));
    expect(startScene.mock.calls[0][1]).toEqual(room);
  });

  test('a room in the address that does not exist leaves the list and says so', async () => {
    const { startScene, onRoomChange } = renderApp(
      { kind: 'signed-in', user: { id: 'u', name: 'A' } },
      'gone',
    );
    expect(await screen.findByText('ルームが見つかりませんでした')).toBeTruthy();
    expect(onRoomChange).toHaveBeenCalledWith(null);
    expect(startScene).not.toHaveBeenCalled();
    // The list loads after the notice; wait for it rather than racing it.
    expect(await screen.findByRole('button', { name: '研究室' })).toBeTruthy();
  });

  test('a room in the address that cannot be read leaves the list and says so', async () => {
    const failing = { ...rooms, get: async () => Promise.reject(new Error('offline')) };
    const { onRoomChange } = renderApp(
      { kind: 'signed-in', user: { id: 'u', name: 'A' } },
      'r1',
      failing,
    );
    expect(await screen.findByText('ルームを開けませんでした')).toBeTruthy();
    expect(onRoomChange).toHaveBeenCalledWith(null);
  });

  test('no scene while signed out', async () => {
    const { session, startScene } = renderApp({ kind: 'checking' });
    expect(screen.getByText('確認しています…')).toBeTruthy();
    session.set({ kind: 'unreachable' });
    expect(screen.getByText(/サーバーに接続できません/)).toBeTruthy();
    session.set({ kind: 'signed-out', code, notice: null });
    expect(screen.queryByRole('button', { name: '新しいルーム' })).toBeNull();
    expect(startScene).not.toHaveBeenCalled();
  });

  test('follows the session from signed out to signed in', async () => {
    const { session } = renderApp({ kind: 'signed-out', code, notice: null });
    session.set({ kind: 'signed-in', user: { id: 'u', name: 'B' } });
    expect(await screen.findByText(/B としてサインインしています/)).toBeTruthy();
  });
});
