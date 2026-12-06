import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Every test file starts from room's and agent's committed migrations, as production does.
await applyD1Migrations(env.ROOM_DB, env.TEST_MIGRATIONS);
await applyD1Migrations(env.AGENT_DB, env.TEST_AGENT_MIGRATIONS);
