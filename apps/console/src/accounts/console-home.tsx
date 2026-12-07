import { useEffect, useMemo, useRef, useState } from 'react';
import { NotOperatorPage } from '@/not-operator-page';
import { operatorApi, type Me } from '@/lib/operator-api';
import { accessToken, beginSignIn, signOut } from '@/lib/session';
import { AccountsPage } from './accounts-page';

type State = { kind: 'loading' } | { kind: 'ready'; me: Me } | { kind: 'failed' };

/** The console's front door: signs in, then shows the accounts page or the not-operator page. */
export function ConsoleHome() {
  const [token] = useState(accessToken);
  const api = useMemo(() => (token ? operatorApi(token) : null), [token]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const redirected = useRef(false);

  // One redirect: StrictMode runs effects twice in development.
  const signIn = useMemo(
    () => () => {
      if (redirected.current) return;
      redirected.current = true;
      void beginSignIn('/');
    },
    [],
  );

  useEffect(() => {
    if (!api) {
      signIn();
      return;
    }
    let live = true;
    void api.me().then((result) => {
      if (!live) return;
      if (result.ok) setState({ kind: 'ready', me: result.value });
      else if (result.error === 'unauthorized') signIn();
      else if (result.error === 'forbidden')
        setState({ kind: 'ready', me: { userId: null, name: null, permissions: {} } });
      else setState({ kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [api, signIn]);

  if (!api || state.kind === 'loading') return <p>サインインしています…</p>;
  if (state.kind === 'failed')
    return <p role="alert">接続できませんでした。もう一度試してください。</p>;

  const { me } = state;
  if (!me.permissions.account?.includes('list')) {
    return (
      <NotOperatorPage
        name={me.name}
        onSignOut={() => void signOut().then(() => location.assign('/'))}
      />
    );
  }
  return <AccountsPage api={api} me={me} onUnauthorized={signIn} />;
}
