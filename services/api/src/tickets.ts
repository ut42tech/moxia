import type { SessionUser } from '@moxia/protocol/rpc';

/**
 * Room tickets (ADR 0012): browsers cannot set headers on a WebSocket, so a signed-in client
 * asks for a short-lived ticket and opens the WebSocket with it. The session token never
 * goes in a URL. A ticket may be used again until it expires; it is bound to one user and
 * one room.
 */

export const TICKET_TTL_SECONDS = 60;

export type TicketClaims = { userId: string; name: string; roomId: string; exp: number };

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Throws on anything that is not base64url. */
function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function hmacKey(secret: string): Promise<CryptoKey> {
  // Env types the secret as a string, but it is undefined when it was never set.
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('TICKET_SECRET is missing or shorter than 32 characters');
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

function isClaims(value: unknown): value is TicketClaims {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.userId === 'string' &&
    typeof v.name === 'string' &&
    typeof v.roomId === 'string' &&
    Number.isInteger(v.exp)
  );
}

/** A ticket for `user` to join `roomId`, valid for TICKET_TTL_SECONDS from `nowSeconds`. */
export async function issueTicket(
  secret: string,
  user: SessionUser,
  roomId: string,
  nowSeconds: number,
): Promise<string> {
  const key = await hmacKey(secret);
  const claims: TicketClaims = {
    userId: user.id,
    name: user.name,
    roomId,
    exp: nowSeconds + TICKET_TTL_SECONDS,
  };
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return `${payload}.${base64url(new Uint8Array(signature))}`;
}

/** The claims, or null when the ticket is malformed, forged, expired or for another room. */
export async function verifyTicket(
  secret: string,
  ticket: string,
  roomId: string,
  nowSeconds: number,
): Promise<TicketClaims | null> {
  const key = await hmacKey(secret);
  const [payload, signature, ...rest] = ticket.split('.');
  if (payload === undefined || signature === undefined || rest.length > 0) return null;
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64url(signature),
      encoder.encode(payload),
    );
    if (!valid) return null;
    const claims: unknown = JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
    if (!isClaims(claims) || claims.roomId !== roomId || claims.exp < nowSeconds) return null;
    return claims;
  } catch {
    return null;
  }
}
