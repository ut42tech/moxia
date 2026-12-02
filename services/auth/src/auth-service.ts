import { WorkerEntrypoint } from 'cloudflare:workers';
import type { AuthRpc, SessionUser } from '@moxia/protocol/rpc';
import { createAuth } from './auth';

/**
 * What other services call over a service binding (ADR 0012): `api` checks a bearer token
 * here. Only the user's id and name leave auth; the email address stays (spec 0003).
 */
export class AuthService extends WorkerEntrypoint<Env> implements AuthRpc {
  async ping(): Promise<'pong'> {
    return 'pong';
  }

  async sessionUser(token: string): Promise<SessionUser | null> {
    if (token === '') return null;
    const session = await createAuth(this.env).api.getSession({
      headers: new Headers({ Authorization: `Bearer ${token}` }),
    });
    return session ? { id: session.user.id, name: session.user.name } : null;
  }
}
