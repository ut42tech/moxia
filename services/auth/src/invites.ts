/** Invites: a single-use, expiring token that lets a user register a first passkey. */

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface OpenInvite {
  userId: string;
  email: string;
  name: string;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class InviteStore {
  constructor(
    private readonly db: D1Database,
    private readonly now: () => number = Date.now,
  ) {}

  /** Replaces the user's invite with a new one; returns the token, which is not stored. */
  async issue(userId: string): Promise<{ token: string; expiresAt: number }> {
    const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const createdAt = this.now();
    const expiresAt = createdAt + INVITE_TTL_MS;
    await this.db
      .prepare(
        `insert into "invite" ("id","userId","tokenHash","expiresAt","usedAt","createdAt")
         values (?,?,?,?,null,?)
         on conflict ("userId") do update set
           "id" = excluded."id", "tokenHash" = excluded."tokenHash",
           "expiresAt" = excluded."expiresAt", "usedAt" = null, "createdAt" = excluded."createdAt"`,
      )
      .bind(crypto.randomUUID(), userId, await sha256Hex(token), expiresAt, createdAt)
      .run();
    return { token, expiresAt };
  }

  /** The invite for this token if it is unused, unexpired and its user has no passkey. */
  async findOpen(token: string): Promise<OpenInvite | null> {
    return this.db
      .prepare(
        `select u."id" as userId, u."email" as email, u."name" as name
         from "invite" i join "user" u on u."id" = i."userId"
         where i."tokenHash" = ? and i."usedAt" is null and i."expiresAt" > ?
           and not exists (select 1 from "passkey" p where p."userId" = i."userId")`,
      )
      .bind(await sha256Hex(token), this.now())
      .first<OpenInvite>();
  }

  /** Uses up the open invite for this token if it belongs to userId; false otherwise. */
  async consume(token: string, userId: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        `update "invite" set "usedAt" = ?
         where "tokenHash" = ? and "userId" = ? and "usedAt" is null and "expiresAt" > ?
           and not exists (select 1 from "passkey" p where p."userId" = "invite"."userId")`,
      )
      .bind(this.now(), await sha256Hex(token), userId, this.now())
      .run();
    return result.meta.changes === 1;
  }
}
