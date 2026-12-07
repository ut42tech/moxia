import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('@/lib/session', () => ({
  accessToken: vi.fn(),
  beginSignIn: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
}));
vi.mock('@/lib/operator-api', () => ({ operatorApi: vi.fn() }));

import { operatorApi } from '@/lib/operator-api';
import { accessToken, beginSignIn, signOut } from '@/lib/session';
import { ConsoleHome } from './console-home';

const api = (me: unknown, accounts: unknown = { ok: true, value: [] }) =>
  vi.mocked(operatorApi).mockReturnValue({
    me: async () => me,
    accounts: async () => accounts,
  } as never);

beforeEach(() => {
  vi.mocked(beginSignIn).mockClear();
  vi.mocked(signOut).mockClear();
});
afterEach(cleanup);

describe('ConsoleHome', () => {
  it('starts sign-in when there is no token', async () => {
    vi.mocked(accessToken).mockReturnValue(null);
    render(<ConsoleHome />);
    await vi.waitFor(() => expect(beginSignIn).toHaveBeenCalledWith('/'));
  });

  it('starts sign-in again when me() is unauthorized', async () => {
    vi.mocked(accessToken).mockReturnValue('tok');
    api({ ok: false, error: 'unauthorized' });
    render(<ConsoleHome />);
    await vi.waitFor(() => expect(beginSignIn).toHaveBeenCalledWith('/'));
  });

  it('shows the not-operator page when me() is forbidden', async () => {
    vi.mocked(accessToken).mockReturnValue('tok');
    api({ ok: false, error: 'forbidden' });
    render(<ConsoleHome />);
    expect(await screen.findByRole('button', { name: 'サインアウト' })).toBeTruthy();
  });

  it('shows the not-operator page with sign-out without account:list', async () => {
    const user = userEvent.setup();
    vi.mocked(accessToken).mockReturnValue('tok');
    api({ ok: true, value: { userId: 'u', name: 'U', permissions: {} } });
    render(<ConsoleHome />);
    await user.click(await screen.findByRole('button', { name: 'サインアウト' }));
    expect(signOut).toHaveBeenCalled();
  });

  it('shows the accounts page for an operator', async () => {
    vi.mocked(accessToken).mockReturnValue('tok');
    api({ ok: true, value: { userId: 'u', name: 'U', permissions: { account: ['list'] } } });
    render(<ConsoleHome />);
    expect(await screen.findByText(/アカウント（0）/)).toBeTruthy();
  });
});
