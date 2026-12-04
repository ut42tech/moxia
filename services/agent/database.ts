/**
 * agent's D1 database (ADR 0024, ADR 0028): only the UserAgent DO writes it. It keeps what
 * each user's agent produced for them. The config and the migration scripts name these IDs.
 */
export const AGENT_DATABASE = {
  name: 'moxia-agent',
  /** Development only: `cf d1 migrations apply` needs an ID in UUID form. Never a real database. */
  localId: '00000000-0000-4000-8000-00000000a6e7',
  /** Not created yet: replace with the production database's ID when it is created. */
  productionId: '00000000-0000-4000-8000-000000000000',
} as const;
