import { createFileRoute } from '@tanstack/react-router';
import { DevicePage } from '@/device/device-page';
import { deviceApprovalApi } from '@/lib/device-approval';

export const Route = createFileRoute('/device')({
  // `user_code` from verification_uri_complete. The router still reads a value that is
  // exactly a number (23456789) as a number, so it is turned back into the same string.
  validateSearch: (search: Record<string, unknown>): { user_code?: string } => {
    const code = search.user_code;
    return typeof code === 'string' || typeof code === 'number' ? { user_code: String(code) } : {};
  },
  component: Device,
});

function Device() {
  const { user_code } = Route.useSearch();
  return <DevicePage key={user_code} initialCode={user_code} api={deviceApprovalApi} />;
}
