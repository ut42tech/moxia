import { createFileRoute } from '@tanstack/react-router';
import { InvitePage } from '@/invite/invite-page';
import { inviteApi } from '@/lib/invites';

export const Route = createFileRoute('/invite/$token')({
  component: Invite,
});

function Invite() {
  const { token } = Route.useParams();
  return <InvitePage key={token} token={token} api={inviteApi} />;
}
