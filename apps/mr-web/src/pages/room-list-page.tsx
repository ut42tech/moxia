import { roomTitle, type RoomSummary } from '@moxia/protocol';
import { Alert, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@moxia/ui/components/card';
import { Input } from '@moxia/ui/components/input';
import { useCallback, useEffect, useState } from 'react';
import { roomLabel } from '../room/room-label';
import type { RoomsApi } from './rooms-api';

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rooms: RoomSummary[] };

/**
 * The room list before mixed reality (spec 0002), like the conversation history of an AI
 * chat app: newest activity first, a new room, rename, and picking one to enter it.
 */
export function RoomListPage({
  name,
  rooms,
  onPick,
  onSignOut,
}: {
  name: string;
  rooms: RoomsApi;
  onPick: (room: RoomSummary) => void;
  onSignOut: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [createFailed, setCreateFailed] = useState(false);
  // A headset controller often double-taps; one tap makes one room.
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    setLoaded({ kind: 'loading' });
    // Promise.resolve().then: a list that throws at once still ends as "failed".
    Promise.resolve()
      .then(() => rooms.list())
      .then(
        (list) => setLoaded({ kind: 'ready', rooms: list }),
        () => setLoaded({ kind: 'failed' }),
      );
  }, [rooms]);

  useEffect(load, [load]);

  const create = async () => {
    if (creating) return;
    setCreating(true);
    setCreateFailed(false);
    try {
      onPick(await rooms.create());
    } catch {
      setCreateFailed(true);
    } finally {
      setCreating(false);
    }
  };

  const replace = (room: RoomSummary) =>
    setLoaded((current) =>
      current.kind === 'ready'
        ? { kind: 'ready', rooms: current.rooms.map((r) => (r.id === room.id ? room : r)) }
        : current,
    );

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle>
          <h1>{name} としてサインインしています</h1>
        </CardTitle>
        <Button variant="outline" onClick={onSignOut}>
          サインアウト
        </Button>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Button disabled={creating} onClick={() => void create()}>
          新しいルーム
        </Button>
        {createFailed && (
          <Alert variant="destructive">
            <AlertTitle>ルームを作れませんでした</AlertTitle>
          </Alert>
        )}
        {loaded.kind === 'loading' && (
          <p className="text-center text-muted-foreground">読み込んでいます…</p>
        )}
        {loaded.kind === 'failed' && (
          <Alert variant="destructive">
            <AlertTitle>ルームを読み込めませんでした</AlertTitle>
            <Button variant="outline" onClick={load}>
              再読み込み
            </Button>
          </Alert>
        )}
        {loaded.kind === 'ready' && (
          <ul className="grid gap-2">
            {loaded.rooms.map((room) => (
              <RoomRow
                key={room.id}
                room={room}
                onPick={() => onPick(room)}
                onRename={async (title) => replace(await rooms.rename(room.id, title))}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const INVALID_TITLE = '名前は1〜80文字の1行にしてください';
const RENAME_FAILED = '名前を変更できませんでした';

function RoomRow({
  room,
  onPick,
  onRename,
}: {
  room: RoomSummary;
  onPick: () => void;
  onRename: (title: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const parsed = roomTitle.safeParse(draft ?? '');
    if (!parsed.success) {
      setError(INVALID_TITLE);
      return;
    }
    try {
      await onRename(parsed.data);
      setDraft(null);
      setError(null);
    } catch {
      setError(RENAME_FAILED);
    }
  };

  if (draft !== null) {
    return (
      <li className="grid gap-2">
        <Input aria-label="ルームの名前" value={draft} onChange={(e) => setDraft(e.target.value)} />
        {error !== null && <p className="text-sm text-destructive">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setDraft(null);
              setError(null);
            }}
          >
            キャンセル
          </Button>
          <Button onClick={() => void save()}>保存</Button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex gap-2">
      <Button variant="secondary" className="flex-1 justify-start" onClick={onPick}>
        {roomLabel(room)}
      </Button>
      <Button variant="ghost" onClick={() => setDraft(room.title ?? '')}>
        名前を変更
      </Button>
    </li>
  );
}
