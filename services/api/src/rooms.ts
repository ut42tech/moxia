import { Hono } from 'hono';
import { allowedOrigins } from './origins';
import { roomStub } from './stubs';

const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Routes a client's WebSocket to its Room DO (ADR 0014).
 * WebSockets have no CORS, so a browser's Origin is checked here. Non-browser clients send
 * no Origin; the join ticket (ADR 0012, spec 0003) will cover them.
 */
export const rooms = new Hono<{ Bindings: Env }>().get('/:roomId/connect', (c) => {
  const roomId = c.req.param('roomId');
  if (!ROOM_ID.test(roomId)) return c.text('invalid room id', 400);
  if (c.req.header('Upgrade') !== 'websocket') return c.text('expected a WebSocket upgrade', 426);
  const origin = c.req.header('Origin');
  if (origin !== undefined && !allowedOrigins(c.env).includes(origin)) {
    return c.text('origin not allowed', 403);
  }

  const headers = new Headers(c.req.raw.headers);
  headers.set('x-room-id', roomId);
  return roomStub(c.env, roomId).fetch(new Request(c.req.raw, { headers }));
});
