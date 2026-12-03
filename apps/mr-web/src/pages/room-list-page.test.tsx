import type { RoomSummary } from '@moxia/protocol';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { RoomsApi } from './rooms-api';
import { RoomListPage } from './room-list-page';

afterEach(cleanup);

const older: RoomSummary = { id: 'r-old', title: '研究室', createdAt: 1, lastActiveAt: 1 };
const newer: RoomSummary = { id: 'r-new', title: 'ゼミ', createdAt: 2, lastActiveAt: 2 };

function fakeRooms(overrides: Partial<RoomsApi> = {}): RoomsApi {
  return {
    list: vi.fn(async () => [newer, older]),
    get: vi.fn(async () => null),
    create: vi.fn(async () => ({ id: 'r-made', title: 'x', createdAt: 3, lastActiveAt: 3 })),
    rename: vi.fn(async (id: string, title: string) => ({ ...older, id, title })),
    ...overrides,
  };
}

function renderPage(rooms = fakeRooms()) {
  const onPick = vi.fn();
  const onSignOut = vi.fn();
  render(<RoomListPage name="A" rooms={rooms} onPick={onPick} onSignOut={onSignOut} />);
  return { rooms, onPick, onSignOut };
}

describe('RoomListPage', () => {
  test('lists rooms in the order given, with the account name', async () => {
    renderPage();
    const items = await screen.findAllByRole('button', { name: /^(ゼミ|研究室)$/ });
    expect(items.map((b) => b.textContent)).toEqual(['ゼミ', '研究室']);
    expect(screen.getByText(/A としてサインインしています/)).toBeTruthy();
  });

  test('picking a room calls onPick with it', async () => {
    const { onPick } = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: '研究室' }));
    expect(onPick).toHaveBeenCalledWith(older);
  });

  test('新しいルーム creates a room and enters it', async () => {
    const { rooms, onPick } = renderPage();
    await screen.findByRole('button', { name: 'ゼミ' });
    await userEvent.click(screen.getByRole('button', { name: '新しいルーム' }));
    expect(rooms.create).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'r-made' }));
  });

  test('新しいルーム makes one room however often it is tapped while waiting', async () => {
    let finish: (room: RoomSummary) => void = () => {};
    const create = vi.fn(() => new Promise<RoomSummary>((resolve) => (finish = resolve)));
    const { onPick } = renderPage(fakeRooms({ create }));
    await screen.findByRole('button', { name: 'ゼミ' });
    const button = screen.getByRole('button', { name: '新しいルーム' });
    await userEvent.click(button);
    await userEvent.click(button);
    finish(newer);
    await vi.waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('a failed create says so and stays on the list', async () => {
    const { onPick } = renderPage(
      fakeRooms({
        create: vi.fn(async () => Promise.reject(new Error('room create refused: 503'))),
      }),
    );
    await screen.findByRole('button', { name: 'ゼミ' });
    await userEvent.click(screen.getByRole('button', { name: '新しいルーム' }));
    expect(await screen.findByText('ルームを作れませんでした')).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
  });

  test('renaming shows the new title', async () => {
    const { rooms } = renderPage();
    await screen.findByRole('button', { name: '研究室' });
    await userEvent.click(screen.getAllByRole('button', { name: '名前を変更' })[1]);
    const input = screen.getByRole('textbox', { name: 'ルームの名前' });
    await userEvent.clear(input);
    await userEvent.type(input, '輪講');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(rooms.rename).toHaveBeenCalledWith('r-old', '輪講');
    expect(await screen.findByRole('button', { name: '輪講' })).toBeTruthy();
  });

  test.each([[''], ['x'.repeat(81)]])('rename refuses %j without a request', async (title) => {
    const { rooms } = renderPage();
    await screen.findByRole('button', { name: '研究室' });
    await userEvent.click(screen.getAllByRole('button', { name: '名前を変更' })[1]);
    const input = screen.getByRole('textbox', { name: 'ルームの名前' });
    await userEvent.clear(input);
    if (title) await userEvent.type(input, title);
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('名前は1〜80文字の1行にしてください')).toBeTruthy();
    expect(rooms.rename).not.toHaveBeenCalled();
  });

  test('a refused rename keeps the old title', async () => {
    renderPage(
      fakeRooms({
        rename: vi.fn(async () => Promise.reject(new Error('room rename refused: 503'))),
      }),
    );
    await screen.findByRole('button', { name: '研究室' });
    await userEvent.click(screen.getAllByRole('button', { name: '名前を変更' })[1]);
    const input = screen.getByRole('textbox', { name: 'ルームの名前' });
    await userEvent.clear(input);
    await userEvent.type(input, '輪講');
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('名前を変更できませんでした')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(screen.getByRole('button', { name: '研究室' })).toBeTruthy();
  });

  test('a list call that throws at once is still shown as failed', async () => {
    renderPage(
      fakeRooms({
        list: vi.fn(() => {
          throw new Error('not signed in');
        }),
      }),
    );
    expect(await screen.findByText('ルームを読み込めませんでした')).toBeTruthy();
  });

  test('a failed list says so and can be retried', async () => {
    const list = vi
      .fn<RoomsApi['list']>()
      .mockRejectedValueOnce(new Error('room list refused: 503'))
      .mockResolvedValueOnce([older]);
    renderPage(fakeRooms({ list }));
    expect(await screen.findByText('ルームを読み込めませんでした')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(await screen.findByRole('button', { name: '研究室' })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  test('sign-out calls back', async () => {
    const { onSignOut } = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'サインアウト' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
