import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { accessToken, beginSignIn } from '@/lib/session';

// Placeholder: the operator page replaces this once it is built on the new API.
function Home() {
  const signedIn = accessToken() !== null;
  useEffect(() => {
    if (!signedIn) void beginSignIn('/');
  }, [signedIn]);
  return <p>{signedIn ? 'Signed in.' : 'Redirecting to sign in…'}</p>;
}

export const Route = createFileRoute('/')({ component: Home });
