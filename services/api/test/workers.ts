import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The Workers api binds to, run next to it in tests from their own Build Output. */
const services = ['auth', 'room', 'agent'] as const;

/** The parts of a Build Output `worker.config.json` these tests read. */
interface BuiltWorkerConfig {
  name: string;
  compatibilityDate: string;
  compatibilityFlags?: string[];
  env?: Record<
    string,
    | { type: 'text'; value: string }
    | { type: 'durable-object'; worker: string; exportName: string }
    | { type: 'd1'; name: string; id: string }
    | { type: string }
  >;
}

function dir(service: string): string {
  return resolve(import.meta.dirname, '../..', service);
}

function builtModules(bundle: string) {
  const files = readdirSync(bundle, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.js') && file !== 'index.js')
    .sort();
  return ['index.js', ...files].map((file) => ({
    type: 'ESModule' as const,
    path: resolve(bundle, file),
  }));
}

/**
 * Miniflare options for each bound Worker, from its built config and bundle.
 * Builds them first: the output is git-ignored, and its chunk names change between builds.
 */
export function boundWorkers() {
  for (const service of services) {
    execFileSync('vp', ['build'], { cwd: dir(service), stdio: 'ignore' });
  }
  return services.map((service) => {
    const out = resolve(dir(service), '.cloudflare/output/v1/workers/default');
    const config = JSON.parse(
      readFileSync(resolve(out, 'worker.config.json'), 'utf8'),
    ) as BuiltWorkerConfig;
    const env = Object.entries(config.env ?? {});
    const bundle = resolve(out, 'bundle');
    return {
      name: config.name,
      // List every built module: the entry first, then its chunks (some are loaded dynamically,
      // which Miniflare cannot discover). Names are relative to the Worker's own bundle.
      modulesRoot: bundle,
      modules: builtModules(bundle),
      compatibilityDate: config.compatibilityDate,
      compatibilityFlags: config.compatibilityFlags,
      bindings: Object.fromEntries(
        env.flatMap(([name, b]) => (b.type === 'text' && 'value' in b ? [[name, b.value]] : [])),
      ),
      // By ID, so a bound Worker and api share a database they both bind (ADR 0024).
      d1Databases: Object.fromEntries(
        env.flatMap(([name, b]) => (b.type === 'd1' && 'id' in b ? [[name, b.id]] : [])),
      ),
      durableObjects: Object.fromEntries(
        env.flatMap(([name, b]) => {
          if (b.type !== 'durable-object' || !('exportName' in b)) return [];
          const own = b.worker === config.name;
          return [
            [
              name,
              {
                className: b.exportName,
                scriptName: own ? undefined : b.worker,
                useSQLite: own,
              },
            ],
          ];
        }),
      ),
    };
  });
}
