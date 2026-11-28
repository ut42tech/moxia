import { Hono } from 'hono';
import { agentStub, roomStub } from './stubs';

const WIRING = 'wiring';

async function reachable(check: () => Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch {
    return false;
  }
}

/**
 * In production, /health answers for api alone and wakes nothing.
 * In development it also checks every binding, including the Room → Agent → Room round trip.
 */
export const health = new Hono<{ Bindings: Env }>().get('/', async (c) => {
  if (c.env.ENVIRONMENT !== 'development') return c.json({ service: 'api', ok: true });

  const [auth, agent, wiring] = await Promise.all([
    reachable(async () => (await c.env.AUTH.fetch('https://auth/api/health')).ok),
    reachable(async () => (await agentStub(c.env, WIRING).ping()) === 'pong'),
    roomStub(c.env, WIRING)
      .checkWiring(WIRING)
      .catch(() => null),
  ]);
  return c.json({
    service: 'api',
    ok: true,
    auth,
    room: wiring?.room ?? false,
    agent,
    roundTrip: wiring?.roundTrip ?? false,
  });
});
