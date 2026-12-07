import { createFileRoute } from '@tanstack/react-router';
import { signInApi } from '@/lib/sign-in';
import { SignInPage } from '@/sign-in/sign-in-page';

// The login page of the OAuth server (oauthProvider's `loginPage`). The signed query it sends
// is read from the address bar, as the client plugin does, and is not parsed into route params.
export const Route = createFileRoute('/sign-in')({
  component: () => <SignInPage api={signInApi} search={location.search} />,
});
