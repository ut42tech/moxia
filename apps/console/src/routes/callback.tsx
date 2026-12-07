import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { beginSignIn, completeSignIn } from '@/lib/session';

function Callback() {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // The code can be exchanged once; StrictMode runs effects twice in development.
    if (started.current) return;
    started.current = true;
    completeSignIn(new URL(location.href)).then(
      ({ returnTo }) => navigate({ to: returnTo, replace: true }),
      () => {
        // Drop the code and state from the address bar.
        history.replaceState(null, '', '/callback');
        setFailed(true);
      },
    );
  }, [navigate]);

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert">サインインできませんでした</p>
        <button type="button" className="underline" onClick={() => void beginSignIn('/')}>
          もう一度サインイン
        </button>
      </div>
    );
  }
  return <p>サインインしています…</p>;
}

export const Route = createFileRoute('/callback')({ component: Callback });
