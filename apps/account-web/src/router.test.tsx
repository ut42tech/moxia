import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { createAppRouter } from './router';

// The page's calls to auth are not under test here.
vi.mock('@/lib/device-approval', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  deviceApprovalApi: {
    signOut: async () => {},
    signIn: async () => ({ ok: false, reason: 'failed' }),
    claim: async () => ({ ok: false, reason: 'invalid' }),
    decide: async () => false,
  },
}));

afterEach(cleanup);

describe('the router', () => {
  // Device-code phishing: a code sent as a link must not be pre-filled. The person types
  // the code their headset shows.
  test('/device ignores a code in the link and asks for one', async () => {
    const history = createMemoryHistory({ initialEntries: ['/device?user_code=ABCD-EFGH'] });
    render(<RouterProvider router={createAppRouter(history)} />);
    expect(await screen.findByLabelText('コード')).toBeTruthy();
    expect(screen.queryByText('ABCD-EFGH')).toBeNull();
  });
});
