import { Hono } from 'hono';
import { allowedOrigins } from './origins';
import { requireUser, type SignedIn } from './session';
import { roomStub } from './stubs';
import { issueTicket, verifyTicket } from './tickets';

const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Joining a room (ADR 0012, 0014): a signed-in client gets a one-minute ticket, then opens
 * its WebSocket with `?ticket=…`, because browsers cannot set headers on a WebSocket.
 */
export const rooms = new Hono<SignedIn>()
  .use('/:roomId/*', async (c, next) => {
    if (!ROOM_ID.test(c.req.param('roomId'))) return c.text('invalid room id', 400);
    await next();
  })
  .post('/:roomId/ticket', requireUser, async (c) => {
    const ticket = await issueTicket(
      c.env.TICKET_SECRET,
      c.get('user'),
      c.req.param('roomId'),
      nowSeconds(),
    );
    return c.json({ ticket });
  })
  /**
   * Routes the WebSocket to its Room DO with the ticket's user. WebSockets have no CORS, so
   * a browser's Origin is checked here; clients without one still need a ticket.
   */
  .get('/:roomId/connect', async (c) => {
    const roomId = c.req.param('roomId');
    if (c.req.header('Upgrade') !== 'websocket') return c.text('expected a WebSocket upgrade', 426);
    const origin = c.req.header('Origin');
    if (origin !== undefined && !allowedOrigins(c.env).includes(origin)) {
      return c.text('origin not allowed', 403);
    }
    const claims = await verifyTicket(
      c.env.TICKET_SECRET,
      c.req.query('ticket') ?? '',
      roomId,
      nowSeconds(),
    );
    if (claims === null) return c.text('a valid ticket is required', 401);

    const headers = new Headers(c.req.raw.headers);
    headers.set('x-room-id', roomId);
    headers.set('x-user-id', claims.userId);
    // Header values must be ByteStrings; display names are not.
    headers.set('x-user-name', encodeURIComponent(claims.name));
    return roomStub(c.env, roomId).fetch(new Request(c.req.raw, { headers }));
  });
