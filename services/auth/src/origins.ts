/** The app origins allowed to call this service, from the comma-separated ALLOWED_ORIGINS var. */
export function allowedOrigins(env: { ALLOWED_ORIGINS: string }): string[] {
  return env.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
}
