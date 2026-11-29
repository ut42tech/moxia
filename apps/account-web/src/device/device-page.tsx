import { Alert, AlertDescription, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import {
  type ClaimResult,
  clientName,
  type DeviceApprovalApi,
  formatUserCode,
} from '@/lib/device-approval';

type Account = { name: string; email: string };
type Unusable = Extract<ClaimResult, { ok: false }>['reason'];

type State =
  | { kind: 'enter-code' }
  | { kind: 'ready'; userCode: string }
  | { kind: 'signing-in'; userCode: string }
  | { kind: 'confirm'; userCode: string; account: Account; clientId: string }
  | { kind: 'deciding'; userCode: string; account: Account; clientId: string }
  | { kind: 'approved'; account: Account }
  | { kind: 'denied' }
  | { kind: 'unusable'; reason: Unusable }
  | { kind: 'unknown-passkey'; userCode: string }
  | { kind: 'cancelled'; userCode: string }
  | { kind: 'failed'; userCode: string };

const UNUSABLE: Record<Unusable, string> = {
  invalid: 'コードが正しくありません。',
  expired: 'コードの期限が切れています。',
  taken: 'このコードは別のアカウントで確認中か、すでに使われています。',
};

/**
 * Approves a headset's device code (spec 0003, ADR 0012). The order is fixed by Better Auth:
 * signing in and then reading the code binds it to this account. So the page never uses a
 * session it did not just create with a passkey. It signs out on load, after every decision
 * and after every failure.
 */
export function DevicePage({ initialCode, api }: { initialCode?: string; api: DeviceApprovalApi }) {
  const [state, setState] = useState<State>(() =>
    initialCode ? { kind: 'ready', userCode: formatUserCode(initialCode) } : { kind: 'enter-code' },
  );
  // A session left on this browser must not claim the code (spec 0003, behavior 3).
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    let current = true;
    void api.signOut().then(() => {
      if (current) setSignedOut(true);
    });
    const onPageHide = () => void api.signOut();
    addEventListener('pagehide', onPageHide);
    return () => {
      current = false;
      removeEventListener('pagehide', onPageHide);
    };
  }, [api]);

  async function signIn(userCode: string) {
    setState({ kind: 'signing-in', userCode });
    const signedIn = await api.signIn();
    if (!signedIn.ok) {
      await api.signOut();
      setState(
        signedIn.reason === 'unknown-passkey'
          ? { kind: 'unknown-passkey', userCode }
          : signedIn.reason === 'cancelled'
            ? { kind: 'cancelled', userCode }
            : { kind: 'failed', userCode },
      );
      return;
    }
    const account = { name: signedIn.name, email: signedIn.email };
    let claimed;
    try {
      claimed = await api.claim(userCode);
    } catch {
      // Lost on the network: the code may or may not be bound to this account. Retrying signs
      // in again, and a code bound to this account is still this account's to decide.
      await api.signOut();
      setState({ kind: 'failed', userCode });
      return;
    }
    if (!claimed.ok) {
      await api.signOut();
      setState({ kind: 'unusable', reason: claimed.reason });
      return;
    }
    setState({ kind: 'confirm', userCode, account, clientId: claimed.clientId });
  }

  async function decide(approve: boolean) {
    if (state.kind !== 'confirm') return;
    const { userCode, account } = state;
    setState({ ...state, kind: 'deciding' });
    let done = false;
    try {
      done = await api.decide(userCode, approve);
    } catch {
      done = false;
    } finally {
      await api.signOut();
    }
    if (!done) setState({ kind: 'failed', userCode });
    else setState(approve ? { kind: 'approved', account } : { kind: 'denied' });
  }

  switch (state.kind) {
    case 'enter-code':
      return <CodeForm onSubmit={(userCode) => setState({ kind: 'ready', userCode })} />;
    case 'ready':
    case 'signing-in':
      return (
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>ヘッドセットのサインイン</h1>
            </CardTitle>
            <CardDescription>
              ヘッドセットに表示されているコードと同じか確かめてから、サインインするアカウントのパスキーを選んでください。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <UserCode code={state.userCode} />
            <Button
              className="w-full"
              disabled={!signedOut || state.kind === 'signing-in'}
              onClick={() => signIn(state.userCode)}
            >
              {state.kind === 'signing-in' ? '確認しています…' : 'パスキーでサインイン'}
            </Button>
          </CardContent>
        </Card>
      );
    case 'confirm':
    case 'deciding': {
      const busy = state.kind === 'deciding';
      return (
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>このヘッドセットを承認しますか</h1>
            </CardTitle>
            <CardDescription>
              {clientName(state.clientId)} を {state.account.name}（{state.account.email}
              ）としてサインインします。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <UserCode code={state.userCode} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={busy} onClick={() => decide(false)}>
                拒否
              </Button>
              <Button disabled={busy} onClick={() => decide(true)}>
                承認
              </Button>
            </div>
          </CardContent>
        </Card>
      );
    }
    case 'approved':
      return (
        <Message title="承認しました">
          ヘッドセットに {state.account.name}{' '}
          としてサインインしました。このページは閉じてかまいません。
        </Message>
      );
    case 'denied':
      return (
        <Message title="拒否しました">
          ヘッドセットはサインインしていません。ヘッドセットには新しいコードが表示されます。
        </Message>
      );
    case 'unusable':
      return (
        <div className="flex flex-col gap-4">
          <Alert variant="destructive">
            <AlertTitle>このコードは使えません</AlertTitle>
            <AlertDescription>
              <p>{UNUSABLE[state.reason]}</p>
              <p>ヘッドセットに表示されている新しいコードで、もう一度お試しください。</p>
            </AlertDescription>
          </Alert>
          <Button variant="outline" onClick={() => setState({ kind: 'enter-code' })}>
            別のコードを入力
          </Button>
        </div>
      );
    case 'unknown-passkey':
    case 'cancelled':
    case 'failed': {
      const { userCode } = state;
      const [title, detail, retry] = {
        'unknown-passkey': [
          'このパスキーは登録されていません',
          '登録が完了しなかったパスキーかもしれません。別のパスキーを選んでください。',
          'もう一度サインイン',
        ],
        cancelled: [
          'サインインが完了しませんでした',
          'パスキーの選択が取り消されました。',
          'もう一度サインイン',
        ],
        failed: ['うまくいきませんでした', '接続を確かめてください。', 'もう一度試す'],
      }[state.kind];
      return (
        <div className="flex flex-col gap-4">
          <Alert variant="destructive">
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>{detail}</AlertDescription>
          </Alert>
          <Button variant="outline" onClick={() => signIn(userCode)}>
            {retry}
          </Button>
        </div>
      );
    }
  }
}

function UserCode({ code }: { code: string }) {
  return (
    <p className="text-center font-mono text-3xl font-semibold tracking-widest" translate="no">
      {code}
    </p>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{title}</h1>
        </CardTitle>
        <CardDescription>{children}</CardDescription>
      </CardHeader>
    </Card>
  );
}

function CodeForm({ onSubmit }: { onSubmit: (userCode: string) => void }) {
  const [value, setValue] = useState('');
  const code = formatUserCode(value);
  const complete = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (complete) onSubmit(code);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>ヘッドセットのサインイン</h1>
        </CardTitle>
        <CardDescription>ヘッドセットに表示されているコードを入力してください。</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <label className="flex flex-col gap-2 text-sm font-medium">
            コード
            <input
              className="h-12 rounded-lg border border-input bg-background px-3 text-center font-mono text-2xl tracking-widest uppercase outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="ABCD-EFGH"
              maxLength={9}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              autoFocus
            />
          </label>
          <Button type="submit" disabled={!complete}>
            次へ
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
