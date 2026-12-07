import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Account, Me, OperatorApi, Result } from '@/lib/operator-api';
import { AccountsPage } from './accounts-page';

afterEach(cleanup);

const FULL: Me = {
  userId: 'op',
  name: 'Op',
  permissions: { account: ['list', 'invite'], operator: ['appoint', 'dismiss'] },
};

const ACCOUNTS: Account[] = [
  {
    userId: 'u1',
    name: 'Alice',
    email: 'alice@example.com',
    createdAt: '2026-12-01T00:00:00Z',
    state: 'registered',
    inviteExpiresAt: null,
    role: 'operator',
  },
  {
    userId: 'u2',
    name: 'Bob',
    email: 'bob@example.com',
    createdAt: '2026-12-01T00:00:00Z',
    state: 'registered',
    inviteExpiresAt: null,
    role: 'user',
  },
  {
    userId: 'u3',
    name: 'Carol',
    email: 'carol@example.com',
    createdAt: '2026-12-01T00:00:00Z',
    state: 'invited',
    inviteExpiresAt: '2026-12-20T00:00:00Z',
    role: 'user',
  },
  {
    userId: 'u4',
    name: 'Dan',
    email: 'dan@example.com',
    createdAt: '2026-12-01T00:00:00Z',
    state: 'no-invite',
    inviteExpiresAt: null,
    role: 'user',
  },
];

function fakeApi(overrides: Partial<Record<keyof OperatorApi, unknown>> = {}) {
  const api = {
    me: vi.fn(),
    accounts: vi.fn(async (): Promise<Result<Account[]>> => ({ ok: true, value: ACCOUNTS })),
    invite: vi.fn(async () => ({
      ok: true,
      value: {
        userId: 'n',
        inviteUrl: 'https://auth.test/invite/abc',
        expiresAt: '2026-12-20T00:00:00Z',
        emailed: true,
      },
    })),
    setRole: vi.fn(async () => ({ ok: true, value: { userId: 'u2', role: 'operator' } })),
    ...overrides,
  };
  return api as unknown as OperatorApi & typeof api;
}

function setup(api = fakeApi(), me = FULL) {
  const onUnauthorized = vi.fn();
  render(<AccountsPage api={api} me={me} onUnauthorized={onUnauthorized} />);
  return { api, onUnauthorized };
}

describe('AccountsPage list', () => {
  it('shows name, email, state and the operator badge', async () => {
    setup();
    const alice = (await screen.findByText('Alice')).closest('li')!;
    expect(within(alice).getByText('alice@example.com')).toBeTruthy();
    expect(within(alice).getByText(/登録済み/)).toBeTruthy();
    expect(within(alice).getByText('運営者')).toBeTruthy();
    const bob = screen.getByText('Bob').closest('li')!;
    expect(within(bob).queryByText('運営者')).toBeNull();
    expect(
      within(screen.getByText('Carol').closest('li')!).getByText(/招待中（.+まで）/),
    ).toBeTruthy();
    expect(within(screen.getByText('Dan').closest('li')!).getByText(/招待なし/)).toBeTruthy();
  });

  it('asks to sign in again when the list is unauthorized', async () => {
    const api = fakeApi({ accounts: vi.fn(async () => ({ ok: false, error: 'unauthorized' })) });
    const { onUnauthorized } = setup(api);
    await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });
});

describe('invite', () => {
  it('sends the email by default and shows the link and the result', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    await screen.findByText('Alice');
    expect((screen.getByLabelText('招待メールを送る') as HTMLInputElement).checked).toBe(true);
    await user.type(screen.getByLabelText('表示名'), 'Eve');
    await user.type(screen.getByLabelText('メールアドレス'), 'eve@example.com');
    await user.click(screen.getByRole('button', { name: '招待リンクを作る' }));
    expect(api.invite).toHaveBeenCalledWith({
      email: 'eve@example.com',
      name: 'Eve',
      sendEmail: true,
    });
    expect(await screen.findByText('https://auth.test/invite/abc')).toBeTruthy();
    expect(screen.getByText(/メールを送りました/)).toBeTruthy();
  });

  it('copies the link', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    setup();
    await screen.findByText('Alice');
    await user.type(screen.getByLabelText('表示名'), 'Eve');
    await user.type(screen.getByLabelText('メールアドレス'), 'eve@example.com');
    await user.click(screen.getByRole('button', { name: '招待リンクを作る' }));
    await user.click(await screen.findByRole('button', { name: 'リンクをコピー' }));
    expect(writeText).toHaveBeenCalledWith('https://auth.test/invite/abc');
    vi.unstubAllGlobals();
  });

  it('fills the form on 再招待', async () => {
    const user = userEvent.setup();
    setup();
    const carol = (await screen.findByText('Carol')).closest('li')!;
    await user.click(within(carol).getByRole('button', { name: '再招待' }));
    expect((screen.getByLabelText('表示名') as HTMLInputElement).value).toBe('Carol');
    expect((screen.getByLabelText('メールアドレス') as HTMLInputElement).value).toBe(
      'carol@example.com',
    );
  });

  it('says when the account already has a passkey', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ invite: vi.fn(async () => ({ ok: false, error: 'has-passkey' })) });
    setup(api);
    await screen.findByText('Alice');
    await user.type(screen.getByLabelText('表示名'), 'Eve');
    await user.type(screen.getByLabelText('メールアドレス'), 'eve@example.com');
    await user.click(screen.getByRole('button', { name: '招待リンクを作る' }));
    expect(await screen.findByText(/もうパスキーを持っています/)).toBeTruthy();
  });

  it('hides the form without account:invite', async () => {
    setup(fakeApi(), { ...FULL, permissions: { account: ['list'] } });
    await screen.findByText('Alice');
    expect(screen.queryByLabelText('表示名')).toBeNull();
    expect(screen.queryByRole('button', { name: '再招待' })).toBeNull();
  });
});

describe('confirmation card', () => {
  async function open(api = fakeApi()) {
    const user = userEvent.setup();
    setup(api);
    const bob = (await screen.findByText('Bob')).closest('li')!;
    await user.click(within(bob).getByRole('button', { name: '運営者にする' }));
    return { user, api };
  }

  it('starts with focus inside the card', async () => {
    await open();
    expect(screen.getByRole('dialog', { hidden: true }).contains(document.activeElement)).toBe(
      true,
    );
  });

  it('does not submit the invite form while open', async () => {
    const { user, api } = await open();
    const form = screen.getByLabelText('表示名', { selector: 'input' }).closest('form')!;
    expect(form.closest('[inert]')).not.toBeNull();
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await user.keyboard('{Enter}');
    expect(api.invite).not.toHaveBeenCalled();
  });

  it('cancels on Escape without calling setRole', async () => {
    const { user, api } = await open();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    expect(api.setRole).not.toHaveBeenCalled();
  });
});

describe('error copy', () => {
  it('says so when the link cannot be copied', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('denied');
        }),
      },
    });
    setup();
    await screen.findByText('Alice');
    await user.type(screen.getByLabelText('表示名'), 'Eve');
    await user.type(screen.getByLabelText('メールアドレス'), 'eve@example.com');
    await user.click(screen.getByRole('button', { name: '招待リンクを作る' }));
    await user.click(await screen.findByRole('button', { name: 'リンクをコピー' }));
    expect(await screen.findByText('コピーできませんでした')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it.each([
    ['not-found', 'アカウントが見つかりません'],
    ['invalid', '変更できませんでした'],
  ])('role change %s shows its own copy', async (error, text) => {
    const user = userEvent.setup();
    setup(fakeApi({ setRole: vi.fn(async () => ({ ok: false, error })) }));
    const bob = (await screen.findByText('Bob')).closest('li')!;
    await user.click(within(bob).getByRole('button', { name: '運営者にする' }));
    await user.click(
      within(screen.getByRole('dialog', { hidden: true })).getByRole('button', {
        name: '運営者にする',
      }),
    );
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe('roles', () => {
  it('asks first and calls setRole only on confirm', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    const bob = (await screen.findByText('Bob')).closest('li')!;
    await user.click(within(bob).getByRole('button', { name: '運営者にする' }));
    const card = screen.getByRole('dialog');
    expect(within(card).getByText(/Bob/)).toBeTruthy();
    expect(api.setRole).not.toHaveBeenCalled();
    await user.click(within(card).getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.setRole).not.toHaveBeenCalled();

    await user.click(within(bob).getByRole('button', { name: '運営者にする' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '運営者にする' }),
    );
    expect(api.setRole).toHaveBeenCalledWith('u2', 'operator');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('dismisses an operator after confirmation', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    const alice = (await screen.findByText('Alice')).closest('li')!;
    await user.click(within(alice).getByRole('button', { name: '運営者から外す' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '運営者から外す' }),
    );
    expect(api.setRole).toHaveBeenCalledWith('u1', 'user');
  });

  it('shows a message for the last operator', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ setRole: vi.fn(async () => ({ ok: false, error: 'last-operator' })) });
    setup(api);
    const alice = (await screen.findByText('Alice')).closest('li')!;
    await user.click(within(alice).getByRole('button', { name: '運営者から外す' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '運営者から外す' }),
    );
    expect(await screen.findByText('最後の運営者は外せません')).toBeTruthy();
  });

  it('offers only what the permissions allow', async () => {
    setup(fakeApi(), { ...FULL, permissions: { account: ['list'], operator: ['appoint'] } });
    await screen.findByText('Alice');
    expect(screen.getAllByRole('button', { name: '運営者にする' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '運営者から外す' })).toBeNull();
  });
});
