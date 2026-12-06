export { ImageWorkflow } from './image-workflow';
export { UserAgent } from './user-agent';

// No public route: agents are reached only through Durable Object bindings.
export default {
  fetch: () => new Response('not found', { status: 404 }),
} satisfies ExportedHandler<Env>;
