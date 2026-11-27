import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { unstable_readConfig } from 'wrangler';

/** The Workers api binds to, run next to it in tests from their own wrangler.jsonc. */
const services = ['auth', 'room', 'agent'] as const;

function dir(service: string): string {
  return resolve(import.meta.dirname, '../..', service);
}

function builtModules(out: string) {
  const files = readdirSync(out, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.js') && file !== 'index.js')
    .sort();
  return ['index.js', ...files].map((file) => ({
    type: 'ESModule' as const,
    path: resolve(out, file),
  }));
}

/** Miniflare options for each bound Worker, from its config and built output. */
export function boundWorkers() {
  return services.map((service) => {
    const config = unstable_readConfig({ config: resolve(dir(service), 'wrangler.jsonc') });
    // The Vite plugin writes each Worker to dist/<name with underscores>/.
    const out = resolve(dir(service), 'dist', config.name!.replace(/-/g, '_'));
    return {
      name: config.name,
      // List every built module: the entry first, then its chunks (some are loaded dynamically,
      // which Miniflare cannot discover). Names are relative to the Worker's own output.
      modulesRoot: out,
      modules: builtModules(out),
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      bindings: config.vars,
      durableObjects: Object.fromEntries(
        config.durable_objects.bindings.map((b) => [
          b.name,
          { className: b.class_name, scriptName: b.script_name, useSQLite: !b.script_name },
        ]),
      ),
    };
  });
}

/** Vitest global setup: build the bound Workers so their output exists. */
export default function setup(): void {
  for (const service of services) {
    execFileSync('vp', ['build'], { cwd: dir(service), stdio: 'ignore' });
  }
}
