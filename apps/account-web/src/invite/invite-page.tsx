import { useEffect, useState } from 'react';
import { Alert, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';
import type { InviteApi } from '@/lib/invites';

type State =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'ready'; name: string; email: string }
  | { kind: 'registering'; name: string; email: string }
  | { kind: 'done' }
  | { kind: 'failed' }
  | { kind: 'offline' };

export function InvitePage({ token, api }: { token: string; api: InviteApi }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  // Bumped by retry so the effect looks the invite up again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api.lookup(token).then(
      (invitee) => {
        if (current) setState(invitee ? { kind: 'ready', ...invitee } : { kind: 'not-found' });
      },
      () => {
        if (current) setState({ kind: 'offline' });
      },
    );
    return () => {
      current = false;
    };
  }, [api, token, attempt]);

  function retry() {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }

  async function register(name: string, email: string) {
    setState({ kind: 'registering', name, email });
    const result = await api.register(token);
    setState(result.ok ? { kind: 'done' } : { kind: 'failed' });
  }

  switch (state.kind) {
    case 'loading':
      return <p className="text-center text-muted-foreground">確認しています…</p>;
    case 'not-found':
      return (
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>この招待リンクは使えません</h1>
            </CardTitle>
            <CardDescription>
              使用済みか、期限が切れているか、正しくないリンクです。新しいリンクを運営者に依頼してください。
            </CardDescription>
          </CardHeader>
        </Card>
      );
    case 'ready':
    case 'registering': {
      const { name, email } = state;
      return (
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>moxia のアカウントを作成</h1>
            </CardTitle>
            <CardDescription>
              {name}（{email}）のパスキーをこの端末に作成します。パスワードは使いません。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              className="w-full"
              disabled={state.kind === 'registering'}
              onClick={() => register(name, email)}
            >
              {state.kind === 'registering' ? '作成しています…' : 'パスキーを作成'}
            </Button>
          </CardContent>
        </Card>
      );
    }
    case 'done':
      return (
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>パスキーを作成しました</h1>
            </CardTitle>
            <CardDescription>
              このパスキーでヘッドセットのサインインを承認できます。このページは閉じてかまいません。
            </CardDescription>
          </CardHeader>
        </Card>
      );
    case 'failed':
    case 'offline':
      return (
        <div className="flex flex-col gap-4">
          <Alert variant="destructive">
            <AlertTitle>
              {state.kind === 'failed'
                ? 'パスキーを作成できませんでした'
                : '接続できませんでした。'}
            </AlertTitle>
          </Alert>
          <Button variant="outline" onClick={retry}>
            もう一度試す
          </Button>
        </div>
      );
  }
}
