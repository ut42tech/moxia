import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { accessToken, beginSignIn } from '@/lib/session';

// Placeholder: the operator page replaces this once it is built on the new API.
function Home() {
  const signedIn = accessToken() !== null;
  const started = useRef(false);
  useEffect(() => {
    // One redirect: StrictMode runs effects twice in development.
    if (signedIn || started.current) return;
    started.current = true;
    void beginSignIn('/');
  }, [signedIn]);
  return <p>{signedIn ? 'サインイン済みです' : 'サインインに移動しています…'}</p>;
}

export const Route = createFileRoute('/')({ component: Home });
