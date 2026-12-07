import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import type { SignInApi } from '@/lib/sign-in';
import { SignInPage } from './sign-in-page';

afterEach(cleanup);

/** A fake that records the order of calls; `signIn` can be replaced. */
function setup(signIn?: SignInApi['signIn']) {
  const calls: string[] = [];
  const api: SignInApi = {
    clientName: (query) => (query.get('sig') ? 'Moxia コンソール' : null),
    signIn: async () => {
      calls.push('signIn');
      // The real one signs out before it resolves.
      return signIn
        ? signIn()
        : (calls.push('signOut'), { ok: true, redirectTo: 'https://console/callback?code=abc' });
    },
  };
  const navigate = (url: string) => void calls.push(`navigate ${url}`);
  return { api, calls, navigate };
}

describe('SignInPage', () => {
  test('names the app asking when the signed query is present', () => {
    const { api, navigate } = setup();
    render(<SignInPage api={api} search="?client_id=console&sig=x" navigate={navigate} />);
    expect(screen.getByRole('heading').textContent).toBe('Moxia コンソール にサインイン');
  });

  test('says the link is invalid without the signed query', () => {
    const { api, navigate } = setup();
    render(<SignInPage api={api} search="" navigate={navigate} />);
    expect(screen.getByText(/リンクが正しくありません/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'パスキーでサインイン' })).toBeNull();
  });

  test('signs in, then navigates to the redirect after the sign-out', async () => {
    const { api, calls, navigate } = setup();
    render(<SignInPage api={api} search="?client_id=console&sig=x" navigate={navigate} />);
    await userEvent.click(screen.getByRole('button', { name: 'パスキーでサインイン' }));
    expect(calls).toEqual(['signIn', 'signOut', 'navigate https://console/callback?code=abc']);
  });

  test('shows a failure and offers to try again', async () => {
    let fail = true;
    const { api, calls, navigate } = setup(async () =>
      fail
        ? { ok: false, message: 'x' }
        : { ok: true, redirectTo: 'https://console/callback?code=abc' },
    );
    render(<SignInPage api={api} search="?client_id=console&sig=x" navigate={navigate} />);
    await userEvent.click(screen.getByRole('button', { name: 'パスキーでサインイン' }));
    expect(await screen.findByText('サインインできませんでした')).toBeTruthy();
    expect(calls.some((call) => call.startsWith('navigate'))).toBe(false);
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'もう一度試す' }));
    await screen.findByText(/移動しています/);
    expect(calls).toEqual(['signIn', 'signIn', 'navigate https://console/callback?code=abc']);
  });
});
