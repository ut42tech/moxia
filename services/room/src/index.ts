export { Room } from './room';

// No public route: the room is reached only through Durable Object bindings.
export default {
  fetch: () => new Response('not found', { status: 404 }),
} satisfies ExportedHandler<Env>;
