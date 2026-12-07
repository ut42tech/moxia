import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { completeSignIn } from '@/lib/session';

function Callback() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // The code can be exchanged once; StrictMode runs effects twice in development.
    if (started.current) return;
    started.current = true;
    completeSignIn(new URL(location.href)).then(
      ({ returnTo }) => navigate({ to: returnTo, replace: true }),
      (e: unknown) => setError(e instanceof Error ? e.message : 'Sign-in failed'),
    );
  }, [navigate]);

  if (error) return <p role="alert">{error}</p>;
  return <p>Signing in…</p>;
}

export const Route = createFileRoute('/callback')({ component: Callback });
