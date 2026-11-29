import { useState, useSyncExternalStore } from 'react';
import type { DeviceSession } from '../session/device-session';
import { ScenePage } from './scene-page';
import { SignInPage } from './sign-in-page';
import { SignedInPage } from './signed-in-page';

export type AppSession = Pick<DeviceSession, 'subscribe' | 'getState' | 'signOut' | 'renewCode'>;

/**
 * The flat pages before mixed reality (ADR 0022). Without a session only sign-in is offered;
 * the scene starts after 「続ける」 (the room list replaces it in spec 0002).
 */
export function App({
  session,
  startScene,
}: {
  session: AppSession;
  startScene: (container: HTMLDivElement) => Promise<void>;
}) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [inScene, setInScene] = useState(false);

  if (state.kind === 'signed-in' && inScene) return <ScenePage start={startScene} />;

  return (
    <main className="mx-auto flex min-h-svh max-w-lg flex-col justify-center gap-6 p-6">
      {state.kind === 'checking' && (
        <p className="text-center text-muted-foreground">確認しています…</p>
      )}
      {state.kind === 'unreachable' && (
        <p className="text-center text-muted-foreground">
          サーバーに接続できません。再試行しています…
        </p>
      )}
      {state.kind === 'signed-out' && (
        <SignInPage code={state.code} notice={state.notice} onRenew={() => session.renewCode()} />
      )}
      {state.kind === 'signed-in' && (
        <SignedInPage
          name={state.user.name}
          onContinue={() => setInScene(true)}
          onSignOut={() => void session.signOut()}
        />
      )}
    </main>
  );
}
