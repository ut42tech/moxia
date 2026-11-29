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
  // Device codes use 2–9, so a code can look like a number.
  test.each(['2E345678', '23456789', 'ABCD-EFGH'])(
    "the link's code %s stays as written",
    async (code) => {
      const plain = code.replace('-', '');
      const history = createMemoryHistory({ initialEntries: [`/device?user_code=${code}`] });
      render(<RouterProvider router={createAppRouter(history)} />);
      expect(await screen.findByText(`${plain.slice(0, 4)}-${plain.slice(4)}`)).toBeTruthy();
    },
  );
});
