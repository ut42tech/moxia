/**
 * The Cloudflare account Moxia's Workers deploy to and its dev server's remote bindings
 * (room's AI) use. Not a secret. Each Worker's cloudflare.config.ts sets it, so `cf` and
 * `pnpm dev` need no `CLOUDFLARE_ACCOUNT_ID` although the login can see several accounts.
 *
 * `CLOUDFLARE_ACCOUNT_ID` still wins when it is set: a fork points everything at its own
 * account with it (or by changing the default here, together with the D1 IDs and hosts in
 * the Worker configs). The default is the account that owns moxia.dev (ADR 0023).
 */
export const CLOUDFLARE_ACCOUNT =
  process.env.CLOUDFLARE_ACCOUNT_ID || 'ad04e30f2d45299199f655f5dfcd2aca';
