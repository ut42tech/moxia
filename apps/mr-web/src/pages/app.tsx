import type { RoomSummary } from '@moxia/protocol';
import { useState, useSyncExternalStore } from 'react';
import type { DeviceSession } from '../session/device-session';
import { ScenePage } from './scene-page';
import { SignInPage } from './sign-in-page';
import { RoomListPage } from './room-list-page';
import type { RoomsApi } from './rooms-api';

export type AppSession = Pick<DeviceSession, 'subscribe' | 'getState' | 'signOut' | 'renewCode'>;

/**
 * The flat pages before mixed reality (ADR 0022). Without a session only sign-in is offered;
 * signed in, the room list (spec 0002), and the scene starts with the room picked there.
 * Leaving the scene goes back to the list by reloading the page (the World starts once).
 */
export function App({
  session,
  rooms,
  startScene,
  onLeave,
}: {
  session: AppSession;
  rooms: RoomsApi;
  startScene: (container: HTMLDivElement, room: RoomSummary) => Promise<void>;
  onLeave: () => void;
}) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [room, setRoom] = useState<RoomSummary | null>(null);

  if (state.kind === 'signed-in' && room !== null) {
    return <ScenePage start={(container) => startScene(container, room)} onLeave={onLeave} />;
  }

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
        <RoomListPage
          name={state.user.name}
          rooms={rooms}
          onPick={setRoom}
          onSignOut={() => void session.signOut()}
        />
      )}
    </main>
  );
}
