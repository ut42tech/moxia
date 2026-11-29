import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { ClaimResult, DeviceApprovalApi, SignInResult } from '@/lib/device-approval';
import { DevicePage } from './device-page';

afterEach(cleanup);

const account: SignInResult = { ok: true, name: 'A', email: 'a@example.com' };

/** A fake that records the order of calls; each method can be replaced. */
function fakeApi(overrides: Partial<DeviceApprovalApi> = {}) {
  const calls: string[] = [];
  const base: DeviceApprovalApi = {
    signOut: async () => {},
    signIn: async () => account,
    claim: async (): Promise<ClaimResult> => ({ ok: true, clientId: 'mr-web' }),
    decide: async () => true,
  };
  const api = { ...base, ...overrides };
  const recorded: DeviceApprovalApi = {
    signOut: () => (calls.push('signOut'), api.signOut()),
    signIn: () => (calls.push('signIn'), api.signIn()),
    claim: (code) => (calls.push(`claim ${code}`), api.claim(code)),
    decide: (code, approve) => (
      calls.push(`${approve ? 'approve' : 'deny'} ${code}`),
      api.decide(code, approve)
    ),
  };
  return { api: recorded, calls };
}

async function enterCode(typed = 'ABCD-EFGH') {
  await userEvent.type(await screen.findByLabelText('コード'), typed);
  await userEvent.click(screen.getByRole('button', { name: '次へ' }));
}

async function signInAndClaim(api: DeviceApprovalApi) {
  render(<DevicePage api={api} />);
  await enterCode();
  await userEvent.click(await screen.findByRole('button', { name: 'パスキーでサインイン' }));
}

describe('DevicePage', () => {
  test('signs out before anything else', async () => {
    let finishSignOut = () => {};
    const { api, calls } = fakeApi({
      signOut: () => new Promise<void>((resolve) => (finishSignOut = resolve)),
    });
    render(<DevicePage api={api} />);
    expect(calls).toEqual(['signOut']);
    await enterCode();
    expect(
      (screen.getByRole('button', { name: 'パスキーでサインイン' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    finishSignOut();
    await vi.waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'パスキーでサインイン' }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  });

  test('takes the code in lower case with a hyphen', async () => {
    const { api, calls } = fakeApi();
    render(<DevicePage api={api} />);
    await enterCode('abcd-efgh');
    await userEvent.click(await screen.findByRole('button', { name: 'パスキーでサインイン' }));
    await screen.findByRole('button', { name: '承認' });
    expect(calls).toContain('claim ABCD-EFGH');
  });

  test('warns against codes received from someone else', async () => {
    render(<DevicePage api={fakeApi().api} />);
    expect(
      await screen.findByText(/ほかの人から送られてきたコードは承認しないでください/),
    ).toBeTruthy();
  });

  test('the code input asks for capitals and no autocorrect', async () => {
    render(<DevicePage api={fakeApi().api} />);
    const input = await screen.findByLabelText('コード');
    expect(input.getAttribute('autocapitalize')).toBe('characters');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.getAttribute('spellcheck')).toBe('false');
  });

  test('shows the code, then signs in with a passkey, then claims', async () => {
    const { api, calls } = fakeApi();
    render(<DevicePage api={api} />);
    await enterCode('abcdefgh');
    expect(await screen.findByText('ABCD-EFGH')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'パスキーでサインイン' }));
    await screen.findByRole('button', { name: '承認' });
    expect(calls).toEqual(['signOut', 'signIn', 'claim ABCD-EFGH']);
  });

  test('shows the account and the app before deciding', async () => {
    await signInAndClaim(fakeApi().api);
    expect(await screen.findByRole('button', { name: '承認' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '拒否' })).toBeTruthy();
    expect(screen.getByText(/A（a@example\.com）/)).toBeTruthy();
    expect(screen.getByText(/moxia（ヘッドセット）/)).toBeTruthy();
    expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
  });

  test('approving signs out afterwards', async () => {
    const { api, calls } = fakeApi();
    await signInAndClaim(api);
    await userEvent.click(await screen.findByRole('button', { name: '承認' }));
    expect(await screen.findByText('承認しました')).toBeTruthy();
    expect(calls.slice(-2)).toEqual(['approve ABCD-EFGH', 'signOut']);
  });

  test('denying signs out afterwards', async () => {
    const { api, calls } = fakeApi();
    await signInAndClaim(api);
    await userEvent.click(await screen.findByRole('button', { name: '拒否' }));
    expect(await screen.findByText('拒否しました')).toBeTruthy();
    expect(calls.slice(-2)).toEqual(['deny ABCD-EFGH', 'signOut']);
  });

  test('a failed decision still signs out', async () => {
    const { api, calls } = fakeApi({ decide: async () => false });
    await signInAndClaim(api);
    await userEvent.click(await screen.findByRole('button', { name: '承認' }));
    expect(await screen.findByText('うまくいきませんでした')).toBeTruthy();
    expect(calls.at(-1)).toBe('signOut');
    expect(screen.getByRole('button', { name: 'もう一度試す' })).toBeTruthy();
  });

  test.each([
    ['invalid', 'コードが正しくありません。'],
    ['expired', 'コードの期限が切れています。'],
    ['taken', 'このコードは別のアカウントで確認中か、すでに使われています。'],
  ] as const)('a code that cannot be claimed (%s) signs out and says so', async (reason, text) => {
    const { api, calls } = fakeApi({ claim: async () => ({ ok: false, reason }) });
    await signInAndClaim(api);
    expect(await screen.findByText('このコードは使えません')).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText(/ヘッドセットに表示されている新しいコード/)).toBeTruthy();
    expect(calls.at(-1)).toBe('signOut');
    expect(screen.queryByRole('button', { name: '承認' })).toBeNull();
  });

  test('a claim that fails on the network signs out and offers a retry', async () => {
    const { api, calls } = fakeApi({
      claim: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    await signInAndClaim(api);
    expect(await screen.findByText('うまくいきませんでした')).toBeTruthy();
    expect(calls.at(-1)).toBe('signOut');
    expect(screen.getByRole('button', { name: 'もう一度試す' })).toBeTruthy();
  });

  test('an unknown passkey asks for another one', async () => {
    const signIn = vi
      .fn<DeviceApprovalApi['signIn']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unknown-passkey' })
      .mockResolvedValueOnce(account);
    await signInAndClaim(fakeApi({ signIn }).api);
    expect(await screen.findByText('このパスキーは登録されていません')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'もう一度サインイン' }));
    expect(await screen.findByRole('button', { name: '承認' })).toBeTruthy();
  });

  test('a cancelled passkey prompt can be retried', async () => {
    const signIn = vi
      .fn<DeviceApprovalApi['signIn']>()
      .mockResolvedValueOnce({ ok: false, reason: 'cancelled' })
      .mockResolvedValueOnce(account);
    await signInAndClaim(fakeApi({ signIn }).api);
    expect(await screen.findByText('サインインが完了しませんでした')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'もう一度サインイン' }));
    expect(await screen.findByRole('button', { name: '承認' })).toBeTruthy();
  });
});
