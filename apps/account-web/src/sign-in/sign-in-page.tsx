import { Alert, AlertDescription, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';
import { useState } from 'react';
import type { SignInApi } from '@/lib/sign-in';

type State = 'ready' | 'signing-in' | 'failed' | 'redirecting';

/**
 * The login page of Moxia's OAuth server: another Moxia app sent the browser here with a signed
 * query. It says which app asks, signs in with a passkey and sends the browser back to the app.
 * The api signs the session out before it resolves, so the session never outlives this page.
 */
export function SignInPage({
  api,
  search,
  navigate = (url) => location.assign(url),
}: {
  api: SignInApi;
  /** The page's query string; the client plugin reads the same one. */
  search: string;
  navigate?: (url: string) => void;
}) {
  const [state, setState] = useState<State>('ready');
  const name = api.clientName(new URLSearchParams(search));

  if (!name) {
    return (
      <Alert variant="destructive">
        <AlertTitle>サインインのリンクが正しくありません</AlertTitle>
        <AlertDescription>
          サインインしたいアプリから、もう一度開き直してください。
        </AlertDescription>
      </Alert>
    );
  }

  async function signIn() {
    setState('signing-in');
    const result = await api.signIn();
    if (!result.ok) {
      setState('failed');
      return;
    }
    setState('redirecting');
    navigate(result.redirectTo);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{name} にサインイン</h1>
          </CardTitle>
          <CardDescription>
            {state === 'redirecting'
              ? `${name} に移動しています…`
              : 'あなたのアカウントのパスキーを選んでください。'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            disabled={state === 'signing-in' || state === 'redirecting'}
            onClick={signIn}
          >
            {state === 'signing-in' ? '確認しています…' : 'パスキーでサインイン'}
          </Button>
        </CardContent>
      </Card>
      {state === 'failed' && (
        <>
          <Alert variant="destructive">
            <AlertTitle>サインインできませんでした</AlertTitle>
            <AlertDescription>
              パスキーの選択が取り消されたか、接続に失敗しました。
            </AlertDescription>
          </Alert>
          <Button variant="outline" onClick={signIn}>
            もう一度試す
          </Button>
        </>
      )}
    </div>
  );
}
