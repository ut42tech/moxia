import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@moxia/ui/components/alert';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';
import { Input } from '@moxia/ui/components/input';
import type { Account, Invited, Me, OperatorApi, OperatorError, Role } from '@/lib/operator-api';
import { ConfirmCard } from './confirm-card';

const ERRORS: Record<OperatorError | 'role-invalid' | 'copy', string> = {
  unauthorized: 'サインインが切れました。',
  forbidden: 'この操作をする権限がありません。',
  'has-passkey': 'このアドレスのアカウントはもうパスキーを持っています。',
  'last-operator': '最後の運営者は外せません',
  'not-registered': 'パスキーを登録した人だけが運営者になれます。',
  'not-found': 'アカウントが見つかりません',
  'role-invalid': '変更できませんでした',
  invalid: '名前とメールアドレスを確かめてください。',
  failed: '接続できませんでした。もう一度試してください。',
  copy: 'コピーできませんでした',
};

const STATES: Record<Account['state'], string> = {
  registered: '登録済み',
  invited: '招待中',
  'no-invite': '招待なし',
};

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' });
}

type Pending = { account: Account; role: Role };

/**
 * The console's accounts page (spec 0003): lists accounts, invites a person (emailing the link
 * and showing it to copy), and appoints or dismisses operators after a confirmation. What is
 * offered follows the signed-in operator's permissions.
 */
export function AccountsPage({
  api,
  me,
  onUnauthorized,
}: {
  api: OperatorApi;
  me: Me;
  onUnauthorized: () => void;
}) {
  const canInvite = me.permissions.account?.includes('invite') ?? false;
  const canAppoint = me.permissions.operator?.includes('appoint') ?? false;
  const canDismiss = me.permissions.operator?.includes('dismiss') ?? false;

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState<keyof typeof ERRORS | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [invited, setInvited] = useState<(Invited & { name: string; sent: boolean }) | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  // Returns true when the call succeeded; a 401 starts sign-in again instead of showing an error.
  const fail = useCallback(
    (result: { ok: false; error: OperatorError }) => {
      if (result.error === 'unauthorized') onUnauthorized();
      else setError(result.error);
    },
    [onUnauthorized],
  );

  const load = useCallback(async () => {
    const result = await api.accounts();
    if (result.ok) setAccounts(result.value);
    else fail(result);
  }, [api, fail]);

  useEffect(() => {
    void load();
  }, [load]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setBusy(true);
    setCopied(false);
    setError(null);
    const result = await api.invite({ email, name, sendEmail });
    if (result.ok) {
      setInvited({ ...result.value, name, sent: sendEmail });
      setName('');
      setEmail('');
      await load();
    } else {
      setInvited(null);
      fail(result);
    }
    setBusy(false);
  }

  function reinvite(account: Account) {
    setName(account.name);
    setEmail(account.email);
    setInvited(null);
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError('copy');
    }
  }

  async function confirmRole() {
    if (!pending) return;
    const { account, role } = pending;
    setPending(null);
    setError(null);
    const result = await api.setRole(account.userId, role);
    if (result.ok) await load();
    else if (result.error === 'invalid') setError('role-invalid');
    else fail(result);
  }

  const appointing = pending?.role === 'operator';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-6" inert={pending !== null}>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {ERRORS[error]}
          </p>
        )}
        {canInvite && (
          <Card>
            <CardHeader>
              <CardTitle>
                <h1>招待する</h1>
              </CardTitle>
              <CardDescription>
                一度だけ使える招待リンクを作ります（7日間有効）。同じアドレスでもう一度招待すると、前のリンクは使えなくなります。
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="flex flex-col gap-3" onSubmit={invite}>
                <Input
                  aria-label="表示名"
                  placeholder="表示名（例：P01）"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <Input
                  type="email"
                  aria-label="メールアドレス"
                  placeholder="メールアドレス"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={sendEmail}
                    onChange={(e) => setSendEmail(e.target.checked)}
                  />
                  招待メールを送る
                </label>
                <Button type="submit" disabled={busy || name.trim() === '' || email.trim() === ''}>
                  {busy ? '作成しています…' : '招待リンクを作る'}
                </Button>
              </form>
              {invited && (
                <Alert className="mt-4">
                  <AlertTitle>
                    {invited.name} さんの招待リンク
                    {invited.emailed
                      ? '（メールを送りました）'
                      : invited.sent
                        ? '（メールは送れませんでした）'
                        : ''}
                  </AlertTitle>
                  <AlertDescription className="flex flex-col gap-2">
                    <code className="break-all text-xs">{invited.inviteUrl}</code>
                    <span className="text-xs">{shortDate(invited.expiresAt)} まで</span>
                    <Button variant="outline" size="sm" onClick={() => copy(invited.inviteUrl)}>
                      {copied ? 'コピーしました' : 'リンクをコピー'}
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>アカウント（{accounts.length}）</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y">
              {accounts.map((account) => (
                <li key={account.userId} className="flex items-center gap-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{account.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{account.email}</span>
                  </div>
                  {account.role === 'operator' && (
                    <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs">運営者</span>
                  )}
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {STATES[account.state]}
                    {account.state === 'invited' && account.inviteExpiresAt
                      ? `（${shortDate(account.inviteExpiresAt)} まで）`
                      : ''}
                  </span>
                  {canInvite && account.state !== 'registered' && (
                    <Button variant="outline" size="sm" onClick={() => reinvite(account)}>
                      再招待
                    </Button>
                  )}
                  {account.state === 'registered' && account.role === 'user' && canAppoint && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPending({ account, role: 'operator' })}
                    >
                      運営者にする
                    </Button>
                  )}
                  {account.role === 'operator' && canDismiss && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPending({ account, role: 'user' })}
                    >
                      運営者から外す
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      {pending && (
        <ConfirmCard
          title={appointing ? '運営者にしますか？' : '運営者から外しますか？'}
          description={
            appointing
              ? `${pending.account.name} さんは、アカウントの招待や運営者の変更ができるようになります。`
              : `${pending.account.name} さんは、コンソールを使えなくなります。`
          }
          action={appointing ? '運営者にする' : '運営者から外す'}
          onConfirm={() => void confirmRole()}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
