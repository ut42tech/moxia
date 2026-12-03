import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { InviteApi } from '@/lib/invites';
import { InvitePage } from './invite-page';

afterEach(cleanup);

const invitee = { name: 'A', email: 'a@example.com' };

function fakeApi(overrides: Partial<InviteApi> = {}): InviteApi {
  return {
    lookup: vi.fn().mockResolvedValue(invitee),
    register: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
}

describe('InvitePage', () => {
  it('registers a passkey for an open invite', async () => {
    const register = vi.fn().mockResolvedValue({ ok: true });
    render(<InvitePage token="t" api={fakeApi({ register })} />);
    expect(screen.getByText('確認しています…')).toBeTruthy();
    expect(await screen.findByText(/A（a@example\.com）/)).toBeTruthy();
    expect(screen.getByText('Moxia のアカウントを作成')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'パスキーを作成' }));

    expect(await screen.findByText('パスキーを作成しました')).toBeTruthy();
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('t');
  });

  it('says the link is unusable when the invite is not found', async () => {
    render(<InvitePage token="t" api={fakeApi({ lookup: vi.fn().mockResolvedValue(null) })} />);
    expect(await screen.findByText('この招待リンクは使えません')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('looks the invite up again after a failed registration', async () => {
    const lookup = vi.fn().mockResolvedValueOnce(invitee).mockResolvedValueOnce(null);
    const api = fakeApi({
      lookup,
      register: vi.fn().mockResolvedValue({ ok: false, message: 'invite is not valid' }),
    });
    render(<InvitePage token="t" api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'パスキーを作成' }));
    expect(await screen.findByText('パスキーを作成できませんでした')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'もう一度試す' }));

    expect(await screen.findByText('この招待リンクは使えません')).toBeTruthy();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('goes back to ready when the invite is still open after a failure', async () => {
    const api = fakeApi({
      register: vi.fn().mockResolvedValue({ ok: false, message: 'cancelled' }),
    });
    render(<InvitePage token="t" api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'パスキーを作成' }));
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度試す' }));
    expect(await screen.findByRole('button', { name: 'パスキーを作成' })).toBeTruthy();
  });

  it('shows an offline alert and recovers on retry', async () => {
    const lookup = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(invitee);
    render(<InvitePage token="t" api={fakeApi({ lookup })} />);
    expect(await screen.findByText('接続できませんでした。')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'もう一度試す' }));

    expect(await screen.findByText(/A（a@example\.com）/)).toBeTruthy();
  });

  it('disables the button while registering', async () => {
    let finish: (r: { ok: true }) => void = () => {};
    const register = vi.fn().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<InvitePage token="t" api={fakeApi({ register })} />);
    await userEvent.click(await screen.findByRole('button', { name: 'パスキーを作成' }));

    const busy = screen.getByRole('button', { name: '作成しています…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    await userEvent.click(busy);
    expect(register).toHaveBeenCalledTimes(1);

    finish({ ok: true });
    expect(await screen.findByText('パスキーを作成しました')).toBeTruthy();
  });
});
