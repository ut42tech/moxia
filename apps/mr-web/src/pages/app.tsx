import type { RoomSummary } from '@moxia/protocol';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MixedRealityEntry } from '../scene/mixed-reality-entry';
import type { DeviceSession } from '../session/device-session';
import { ScenePage } from './scene-page';
import { SignInPage } from './sign-in-page';
import { RoomListPage } from './room-list-page';
import type { RoomsApi } from './rooms-api';

export type AppSession = Pick<DeviceSession, 'subscribe' | 'getState' | 'signOut' | 'renewCode'>;

/**
 * The flat pages before mixed reality (ADR 0022). Without a session only sign-in is offered;
 * signed in, the room list (spec 0002), and the scene starts with the room picked there.
 * The room is kept in the address (`roomId` in, `onRoomChange` out), so a reload opens it
 * again without the list. Leaving the scene goes back to the list by reloading the page (the
 * World starts once).
 */
export function App({
  session,
  rooms,
  roomId,
  onRoomChange,
  startScene,
  onLeave,
}: {
  session: AppSession;
  rooms: RoomsApi;
  /** The room named in the address when the page loaded. */
  roomId: string | null;
  onRoomChange: (id: string | null) => void;
  startScene: (container: HTMLDivElement, room: RoomSummary) => Promise<MixedRealityEntry>;
  onLeave: () => void;
}) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [room, setRoom] = useState<RoomSummary | null>(null);
  const [opening, setOpening] = useState(roomId);
  const [notice, setNotice] = useState<string | null>(null);
  const signedIn = state.kind === 'signed-in';

  // The room in the address is read once the session is known to be signed in.
  useEffect(() => {
    if (!signedIn || opening === null) return;
    let current = true;
    const fail = (text: string) => {
      if (!current) return;
      setOpening(null);
      setNotice(text);
      onRoomChange(null);
    };
    Promise.resolve()
      .then(() => rooms.get(opening))
      .then(
        (found) => {
          if (found === null) fail('ルームが見つかりませんでした');
          else if (current) {
            setRoom(found);
            setOpening(null);
          }
        },
        () => fail('ルームを開けませんでした'),
      );
    return () => {
      current = false;
    };
  }, [signedIn, opening, rooms, onRoomChange]);

  const pick = (picked: RoomSummary) => {
    setNotice(null);
    setRoom(picked);
    onRoomChange(picked.id);
  };

  if (signedIn && room !== null) {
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
      {signedIn && opening !== null && (
        <p className="text-center text-muted-foreground">ルームを開いています…</p>
      )}
      {signedIn && opening === null && notice !== null && (
        <p role="status" className="text-center text-muted-foreground">
          {notice}
        </p>
      )}
      {state.kind === 'signed-in' && opening === null && (
        <RoomListPage
          name={state.user.name}
          rooms={rooms}
          onPick={pick}
          onSignOut={() => void session.signOut()}
        />
      )}
    </main>
  );
}
