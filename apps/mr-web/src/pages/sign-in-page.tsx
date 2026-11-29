import { Alert, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';
import type { DeviceCode } from '../session/auth-api';
import type { SignInState } from '../session/device-session';

type Notice = Extract<SignInState, { kind: 'signed-out' }>['notice'];

const NOTICES: Record<NonNullable<Notice>, string> = {
  denied: '承認が拒否されました。新しいコードで、もう一度お試しください。',
  expired: 'コードの期限が切れました。新しいコードを表示しています。',
  unreachable: 'サーバーに接続できません。再試行しています…',
};

/** 'ABCDEFGH' → 'ABCD-EFGH', as account-web shows and accepts it. */
function formatUserCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/**
 * The headset's sign-in screen (spec 0003). No QR code: only the wearer sees this screen,
 * so the address and the code are typed on a phone or computer.
 */
export function SignInPage({
  code,
  notice,
  onRenew,
}: {
  code: DeviceCode | null;
  notice: Notice;
  onRenew: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>moxia にサインイン</h1>
        </CardTitle>
        <CardDescription>
          スマートフォンかパソコンで次のアドレスを開き、コードを入力してください。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {notice && (
          <Alert variant={notice === 'unreachable' ? 'default' : 'destructive'}>
            <AlertTitle>{NOTICES[notice]}</AlertTitle>
          </Alert>
        )}
        {code ? (
          <>
            <p className="text-center text-xl font-medium break-all" translate="no">
              {code.verificationUri.replace(/^https?:\/\//, '')}
            </p>
            <p
              className="text-center font-mono text-6xl font-semibold tracking-widest"
              translate="no"
            >
              {formatUserCode(code.userCode)}
            </p>
          </>
        ) : (
          <p className="text-center text-muted-foreground">コードを準備しています…</p>
        )}
        <Button variant="outline" disabled={!code} onClick={onRenew}>
          新しいコードを表示
        </Button>
      </CardContent>
    </Card>
  );
}
