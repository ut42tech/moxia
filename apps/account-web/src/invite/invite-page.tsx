import { useCallback, useEffect, useState } from 'react';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

  const lookup = useCallback(
    async (isCurrent: () => boolean = () => true) => {
      let next: State;
      try {
        const invitee = await api.lookup(token);
        next = invitee ? { kind: 'ready', ...invitee } : { kind: 'not-found' };
      } catch {
        next = { kind: 'offline' };
      }
      if (isCurrent()) setState(next);
    },
    [api, token],
  );

  useEffect(() => {
    let current = true;
    void lookup(() => current);
    return () => {
      current = false;
    };
  }, [lookup]);

  function retry() {
    setState({ kind: 'loading' });
    void lookup();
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
