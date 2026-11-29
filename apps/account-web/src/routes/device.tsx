import { createFileRoute } from '@tanstack/react-router';
import { DevicePage } from '@/device/device-page';
import { deviceApprovalApi } from '@/lib/device-approval';

// No code from the URL: a link carrying someone else's code is how device-code phishing
// works. The person types the code their headset shows.
export const Route = createFileRoute('/device')({
  component: () => <DevicePage api={deviceApprovalApi} />,
});
