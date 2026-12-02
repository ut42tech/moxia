import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Every test file starts from the committed migrations, as production does.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
