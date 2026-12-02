import { isRoomId, renameRoomBody, type RoomSummary } from '@moxia/protocol';
import { setRoomUser } from '@moxia/protocol/rpc';
import { Hono } from 'hono';
import { allowedOrigins } from './origins';
import { findRoom, listRooms } from './room-list';
import { requireUser, type SignedIn } from './session';
import { roomStub } from './stubs';
import { issueTicket, verifyTicket } from './tickets';

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * The room list (spec 0002) and joining a room (ADR 0012, 0014). api reads room's database
 * and asks the Room DO for every write (ADR 0024). There is no delete: removing a room is
 * an operator action.
 */
export const rooms = new Hono<SignedIn>()
  .use('/:roomId/*', async (c, next) => {
    if (!isRoomId(c.req.param('roomId'))) return c.text('invalid room id', 400);
    await next();
  })
  .get('/', requireUser, async (c) => c.json({ rooms: await listRooms(c.env.ROOM_DB) }))
  .post('/', requireUser, async (c) => {
    const id = crypto.randomUUID();
    const createdAt = Date.now();
    await roomStub(c.env, id).create({ id, createdBy: c.get('user').id, createdAt });
    // Answered from what api sent, so a failed read-back cannot hide a room that exists.
    const room: RoomSummary = { id, title: null, createdAt, lastActiveAt: createdAt };
    return c.json({ room }, 201);
  })
  /** One room, for a link that names it (mr-web's `?room=`). */
  .get('/:roomId', requireUser, async (c) => {
    const room = await findRoom(c.env.ROOM_DB, c.req.param('roomId'));
    return room === null ? c.text('no such room', 404) : c.json({ room });
  })
  .patch('/:roomId', requireUser, async (c) => {
    const id = c.req.param('roomId');
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.text('expected JSON', 400);
    }
    const parsed = renameRoomBody.safeParse(body);
    if (!parsed.success) return c.text('invalid title', 400);
    if ((await findRoom(c.env.ROOM_DB, id)) === null) return c.text('no such room', 404);
    await roomStub(c.env, id).rename(id, parsed.data.title);
    return c.json({ room: await findRoom(c.env.ROOM_DB, id) });
  })
  /**
   * A signed-in client gets a one-minute ticket for a room that exists, then opens its
   * WebSocket with `?ticket=…`, because browsers cannot set headers on a WebSocket.
   */
  .post('/:roomId/ticket', requireUser, async (c) => {
    const roomId = c.req.param('roomId');
    if ((await findRoom(c.env.ROOM_DB, roomId)) === null) return c.text('no such room', 404);
    const ticket = await issueTicket(c.env.TICKET_SECRET, c.get('user'), roomId, nowSeconds());
    return c.json({ ticket });
  })
  /**
   * Routes the WebSocket to its Room DO with the ticket's user. WebSockets have no CORS, so
   * a browser's Origin is checked here; clients without one still need a ticket. A ticket is
   * only issued for a room that exists.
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
    setRoomUser(headers, roomId, { id: claims.userId, name: claims.name });
    return roomStub(c.env, roomId).fetch(new Request(c.req.raw, { headers }));
  });
