# Console: notes on the plugin APIs (better-auth 1.7.28)

Read from the installed packages, not from docs for another version. Paths below are relative to
`services/auth/node_modules/`, unless they start with `core:` (`@better-auth/core@1.7.28/dist/`,
under the pnpm store).

Sources, abbreviated:

- `OP-types` = `@better-auth/oauth-provider/dist/oauth-DVZXNLyX.d.mts` (types, `OAuthOptions`).
- `OP-src` = `@better-auth/oauth-provider/dist/authorize-QdQa8Sf6.mjs` (the plugin).
- `OP-util` = `@better-auth/oauth-provider/dist/resource-challenge-BEJw81D9.mjs`.
- `BA-api` = `better-auth/dist/api/index.mjs` (the router).
- `BA-admin` = `better-auth/dist/plugins/admin/` (`admin.mjs`, `routes.mjs`, `types.d.mts`).
- `BA-jwt` = `better-auth/dist/plugins/jwt/` (`index.mjs`, `types.d.mts`).
- `core:verify` = `core:oauth2/verify.d.mts` (re-exported by `better-auth/oauth2`).

## oauthProvider: options (`OAuthOptions`, OP-types)

- Import: `import { oauthProvider } from '@better-auth/oauth-provider'`. Plugin id is `oauth-provider`.
- Login page: `loginPage: string` (required). Authorize redirects there with a signed query (`exp`, `sig`, the original authorize params) appended (`redirectWithPromptCode`, OP-src).
- Consent page: `consentPage: string` (required, even when every client has `skipConsent`).
- Scopes: `scopes?: Scopes` (default `DEFAULT_OAUTH_SCOPES` = `["openid","profile","email","offline_access"]`). Only an `openid` entry makes it an OIDC server. `requireOpenId?: boolean` (default false). `scopeExpirations?` gives shorter token lifetimes per scope.
- Resources: `resources?: Array<string | OAuthResourceInput>`. `OAuthResourceInput` = `{ identifier, name?, accessTokenTtl?, refreshTokenTtl?, signingAlgorithm?, signingKeyId?, allowedScopes?, customClaims?, dpopBoundAccessTokensRequired?, disabled?, metadata? }`.
- Per-resource token TTL: `OAuthResourceInput.accessTokenTtl` (seconds). With several resources the smallest wins (`resolveResourcePolicy`, OP-src). Plugin-wide default is `accessTokenExpiresIn?: number` (default 3600).
- Resource identifier must be an absolute URI without a fragment (RFC 8707); `identifierValidator?` overrides.
- Resource seeding: `resourceSeedMode?: "insertOnly" | "merge" | "overwrite"` (default `"insertOnly"`, so editing `accessTokenTtl` later does not reach an existing row; use `"merge"` for that). `resourceSeedScope?: "adapter" | "process"` (default `"adapter"`; the type's doc says `"process"` suits Cloudflare Workers where Better Auth is built per request, otherwise the table is read on every request). Seeding runs in the plugin's `init` (needs the `oauthResource` table to exist).
- Per-client resource link: `enforcePerClientResources?: boolean`, default true. When true, `/oauth2/token` and `/oauth2/authorize` require an `oauthClientResource` row (`clientId`, `resourceId` = resource `identifier`) for every requested `resource`, else `invalid_target` (`assertClientLinkedToResources`, OP-src). Either insert the link row or set it false. Also `clientRegistrationDefaultResources?`, `cachedResources?: Set<string>`.
- Trusted/cached clients: `cachedTrustedClients?: Set<string>` (client ids). It only caches the DB row in memory and makes the client immutable through the CRUD endpoints (`assertNotTrustedClient`, `getClient`, OP-util). It does NOT define a client in code; the row must still exist in `oauthClient`.
- Grants: `grantTypes?: GrantType[]` (default `["authorization_code","client_credentials","refresh_token"]`). The client row's own `grantTypes` decides per client; `clientAllowsGrant` (OP-util) treats `refresh_token` as allowed whenever `authorization_code` is.
- Refresh token: issued only if the request's scopes include `offline_access` and the client allows `refresh_token` (`isRefreshToken`, `createUserTokens`, OP-src). So "no refresh token" = do not put `offline_access` in `scopes` (and never request it).
- Access token type: a JWT is issued only when a `resource` was requested (an audience exists) and `disableJwtPlugin` is not true; otherwise the access token is opaque (`isJwtAccessToken = audienceClaim && !opts.disableJwtPlugin`, OP-src). The console must send `resource=<identifier>` to both `/oauth2/authorize` and `/oauth2/token`.
- JWT claims: `sub`, `aud`, `client_id`, `azp`, `scope` (space separated), `sid`, `iss`, `iat`, `exp`, `jti` (`createJwtAccessToken`, OP-src). `iss` = `jwt({ jwt: { issuer } }).issuer ?? ctx.baseURL`; with `baseURL: 'https://auth.moxia.dev'` and `basePath: '/api/auth'` `ctx.baseURL` includes the base path, so `iss` = `https://auth.moxia.dev/api/auth` (same value `iss` is built from in `handleIssuerMetadataRequest`).
- Custom claims: `customAccessTokenClaims?: (info: { user?, referenceId?, scopes, resources?, metadata? }) => Awaitable<Record<string, any>>`.
- Other: `disableJwtPlugin?: boolean` (default false), `allowDynamicClientRegistration?` (default false), `allowUnauthenticatedClientRegistration?` (default false), `allowInsecureRedirectUri?: (url: URL) => boolean` (web clients cannot use `http:` loopback redirect URIs by default; needed only for plain-http dev), `rateLimit?: { token?, authorize?, introspect?, revoke?, register?, rotateClientKeys?, userinfo? }` (each `{ window, max } | false`; defaults token 20/60 s, authorize 30/60 s).

### (a) jwt plugin and disabledPaths

- The oauth-provider plugin requires the jwt plugin unless `disableJwtPlugin: true`: `getJwtPlugin` throws `BetterAuthError("jwt_config")` when no `jwt` plugin is installed (OP-util), and it is called at token issuance, metadata and `init`. Install `jwt()` from `better-auth/plugins` (or `better-auth/plugins/jwt`).
- `disabledPaths`: nothing in the installed oauth-provider (`dist/*.mjs`, `dist/*.d.mts`, README) or jwt plugin mentions `disabledPaths` or tells to disable `/token`. Not required by the installed package.
- The jwt plugin does mount `getToken` at `GET /token` (session-authenticated, returns `{ token }`, BA-jwt `index.mjs`), i.e. `/api/auth/token`. Moxia's own OAuth token endpoint is `/oauth2/token`, so `/token` is unrelated and only lets a signed-in session mint a session JWT. Proposal (ours, not from the package): add `"/token"` to `disabledPaths` so the only token-minting route is `/oauth2/token`.
- jwt plugin endpoints: `GET /jwks` (path from `jwt({ jwks: { jwksPath } })`, default `/jwks`), `GET /token`, `signJWT` and `verifyJWT` (server only, no HTTP route). Defaults: key alg EdDSA/Ed25519 (`getDefaultKeyAlg`), JWT `expirationTime` default `15m` (irrelevant to oauth-provider access tokens, which use `accessTokenExpiresIn`/`accessTokenTtl`).
- New tables to migrate (`pnpm --filter @moxia/auth db:generate`): jwt `jwks`; oauth-provider `oauthClient`, `oauthResource`, `oauthClientResource`, plus its token and consent tables; admin adds `role`, `banned`, `banReason`, `banExpires` to `user` and `impersonatedBy` to `session`.

### (b) CORS

- The oauth-provider plugin has no CORS handling for the token endpoint. The only CORS-related header it sets is `Access-Control-Expose-Headers: WWW-Authenticate` on challenge responses (`exposeChallengeHeader`, OP-src; OP-util). No `Access-Control-Allow-*` string exists in `@better-auth/oauth-provider/dist`, `better-auth/dist` or `@better-auth/core/dist`.
- Moxia already does CORS outside Better Auth: `services/auth/src/index.ts` uses `hono/cors` with `origin` from `allowedOrigins(env)` (`ALLOWED_ORIGINS` var, `src/origins.ts`). The console's origin must be added to `ALLOWED_ORIGINS` for browser calls to `/api/auth/oauth2/token`.
- Better Auth's origin check (`originCheckMiddleware`, `better-auth/dist/api/middlewares/origin-check.mjs`) only validates `Origin`/`Referer` against `trustedOrigins` when the request carries a `cookie` header. A cookie-less `POST /oauth2/token` from the console passes without being in `trustedOrigins`; a `POST` with the session cookie (e.g. `/oauth2/consent`, passkey sign-in on the login page) needs the origin in `trustedOrigins`.

## Mounted paths (basePath `/api/auth`)

Endpoints are registered with `createOAuthEndpoint("/oauth2/...")` in OP-src; the router prefixes `basePath` (`router`, BA-api).

- Authorize: `GET /api/auth/oauth2/authorize` (`oauth2AuthorizeEndpoint`; also `POST` through the same endpoint). Rate-limit path `/oauth2/authorize`.
- Token: `POST /api/auth/oauth2/token` (body: `grant_type`, `client_id`, `code`, `code_verifier`, `redirect_uri`, `refresh_token`, `resource`, `scope`, client credentials).
- Revoke: `POST /api/auth/oauth2/revoke`. Also `POST /api/auth/oauth2/introspect`, `GET /api/auth/oauth2/userinfo`, `/api/auth/oauth2/end-session`, `POST /api/auth/oauth2/consent`, `POST /api/auth/oauth2/continue`, `POST /api/auth/oauth2/register`.
- Metadata: `GET /.well-known/oauth-authorization-server/api/auth` and `GET /api/auth/.well-known/oauth-authorization-server` (both answered in `onRequest`, `handleIssuerMetadataRequest`, issuer path = path of the jwt issuer or `baseURL`); `GET /api/auth/.well-known/openid-configuration` only when `scopes` includes `openid`. The metadata names `authorization_endpoint`, `token_endpoint`, `revocation_endpoint`, `introspection_endpoint`, `jwks_uri` (= `/api/auth/jwks`) (`authServerMetadata`, OP-src).
- Client CRUD (session, HTTP): `/oauth2/create-client`, `/oauth2/get-client`, `/oauth2/get-clients`, `/oauth2/public-client`, `/oauth2/public-client-prelogin`, `/oauth2/update-client`, `/oauth2/delete-client`, `/oauth2/client/rotate-secret`, `/oauth2/get-consent(s)`, `/oauth2/update-consent`, `/oauth2/delete-consent`. Admin: `/admin/oauth2/create-client` (`SERVER_ONLY`), `/admin/oauth2/update-client`, `/admin/oauth2/resources`, `/admin/oauth2/resources/:identifier`, `/admin/oauth2/resources/:identifier/clients/:client_id`.
- Login continuation: the plugin's `after` hook matches any endpoint whose response sets the session cookie and whose body carried `oauth_query` (the query string the login page received, `ctx.body?.oauth_query`; its `sig` is verified); it then re-runs authorize and returns JSON (`{ redirect, url }`) instead of a 302 when the request is not a browser navigation (`sec-fetch-mode`). Sign-in calls on the login page (passkey) must send `oauth_query`.
- Existing overlap: Moxia already has `deviceAuthorization()` (`/device/code`, `/device/token`, `/device`). oauth-provider's own device grant is a separate export, `oauthDeviceAuthorization`, and is not added by `oauthProvider()`.

## Creating the console client server-side

- No API sets a fixed `client_id`. `adminCreateOAuthClient` (`/admin/oauth2/create-client`, `SERVER_ONLY`) and `createOAuthClient` take no `client_id` in the body; `persistOAuthClientRegistration` uses `input.clientId ?? opts.generateClientId?.() ?? generateRandomString(32, ...)`, and no endpoint passes `input.clientId` (OP-src). `generateClientId?: () => string` is plugin-wide (every client), so it cannot make just one id fixed. The admin path also needs a session passing `clientPrivileges`.
- So create the row with the adapter, idempotently: `const ctx = await auth.$context` (`better-auth/dist/types/auth.d.mts`), then `ctx.adapter.findOne({ model: 'oauthClient', where: [{ field: 'clientId', value: 'console' }] })` and, when absent, `ctx.adapter.create({ model: 'oauthClient', data })`; then the same for `{ model: 'oauthClientResource', data: { clientId: 'console', resourceId: <identifier>, createdAt: new Date() } }` (what `persistOAuthClientRegistration` does).
- `oauthClient` row fields (camelCase, `SchemaClient`, OP-types; schema at OP-src `oauthClient`): required `clientId` (unique), `redirectUris: string[]`; optional `name`, `scopes: string[]`, `tokenEndpointAuthMethod` (`"none"` for a public client: no secret is generated, PKCE always required), `grantTypes: ["authorization_code"]`, `responseTypes: ["code"]`, `skipConsent: true`, `requirePKCE` (default true), `applicationType: "web" | "native"`, `disabled`, `enableEndSession`, `postLogoutRedirectUris`, `userId`/`referenceId` (omit: an unowned client), `createdAt`, `updatedAt`. `skipConsent` redirects straight to the code unless the request has `prompt=consent` (`authorizeEndpoint`, OP-src).
- The `oauthClient`, `oauthResource` and `oauthClientResource` tables must exist first (migration). `getClient` falls back from `cachedTrustedClients` to this table (OP-util), so the row is read on each request unless `cachedTrustedClients: new Set(['console'])` is set.
- Redirect URI of the console must match exactly one of `redirectUris` (loopback `http:` only with a native client or `allowInsecureRedirectUri`).

## better-auth/oauth2 (resource server side, `core:verify`)

- `verifyAccessTokenRequest(request: ResourceRequestInput, opts: VerifyAccessTokenRequestOptions): Promise<JWTPayload>`: bearer and DPoP, throws an `APIError` with the RFC 6750 challenge on failure.
- `requestToResourceInput(request: Request): ResourceRequestInput`; `ResourceRequestInput` = `{ authorizationHeader: string | null | undefined; dpopProofJwt?: string | null | undefined; method: string; url: string }`.
- `VerifyAccessTokenRequestOptions extends VerifyAccessTokenOptions` with optional `dpop?: { proofMaxAgeSeconds?, replayStore?, signingAlgorithms? }`. `VerifyAccessTokenOptions` = `{ verifyOptions: JWTVerifyOptions & Required<Pick<JWTVerifyOptions, "audience" | "issuer">>; requiredScopes?: readonly string[]; isScopeSatisfied?; jwksUrl?: string; jwksFetch?; jwksCacheKey?; remoteVerify?: VerifyAccessTokenRemote }`. So `audience` (= the resource identifier) and `issuer` (= `https://auth.moxia.dev/api/auth`) are required, and the keys come from `jwksUrl` (`https://auth.moxia.dev/api/auth/jwks`) (or `remoteVerify` introspection with `introspectUrl`, `clientId`, `clientSecret`; a public client has no secret, so use the JWKS).
- Related: `verifyBearerToken(token, opts: VerifyAccessTokenOptions)` (rejects DPoP-bound tokens), `verifyJwsAccessToken(token, { jwksFetch, jwksCacheKey?, verifyOptions })`, `createInsufficientScopeError`, `isInsufficientScopeError`. Local verification drops `typ` from `verifyOptions` (`core:oauth2/verify.mjs`, `const { typ: _typ, audience, ...claimOptions }`).
- The JWKS reaches the verifier by URL only if the verifier can fetch it; in the same process the plugin offers `getLocalJwksSource(context, request)` (`@better-auth/oauth-provider`), marked `@internal` for `jwksFetch`.

## Admin plugin (`admin` from `better-auth/plugins`, BA-admin)

- Options (`AdminOptions`, `types.d.mts`): `ac?: AccessControl`, `roles?: { [key]?: Role }`, `defaultRole?: string` (default `"user"`), `adminRoles?: string | string[]` (default `["admin"]`; each must be a key of `roles`, else `BetterAuthError` "Invalid admin roles", `admin.mjs`), `adminUserIds?: string[]` (these ids always pass `hasPermission`), `impersonationSessionDuration?: number` (default 1 h), `allowImpersonatingAdmins?: boolean` (deprecated, default false; replaced by the `impersonate-admins` permission), `defaultBanReason?`, `defaultBanExpiresIn?`, `bannedUserMessage?`, `schema?`.
- Impersonation switch: there is no boolean to turn it off. It is the permission `user: ["impersonate"]` (and `"impersonate-admins"` for an admin target): do not give them to any role in `roles`. `adminAc` in `better-auth/plugins/admin/access` includes `impersonate`, so custom `roles` should not spread `adminAc.statements` unfiltered. Closing the HTTP route: `disabledPaths: ['/admin/impersonate-user']`.
- Access control: `createAccessControl(statements)` from `better-auth/plugins/access` (also exported from `better-auth/plugins`) returns `{ newRole, statements }`. `defaultStatements`: `user: ["create","list","set-role","ban","impersonate","impersonate-admins","delete","set-password","set-email","set-phone","get","update"]`, `session: ["list","revoke","delete"]` (`better-auth/plugins/admin/access`). `defaultRoles` = `{ admin, user }`; `hasPermission` falls back to `defaultRoles` when `roles` is absent and uses `defaultRole` for a user without a role.
- Endpoint paths (all under `/api/auth`, `createAuthEndpoint` in `routes.mjs`), each with its permission: `/admin/set-role` (`user:set-role`), `/admin/get-user` (`user:get`), `/admin/create-user` (`user:create`), `/admin/update-user` (`user:update`), `/admin/list-users` (`user:list`), `/admin/list-user-sessions` (`session:list`), `/admin/unban-user` and `/admin/ban-user` (`user:ban`), `/admin/impersonate-user` (`user:impersonate`), `/admin/stop-impersonating` (no admin permission, session based), `/admin/revoke-user-session` and `/admin/revoke-user-sessions` (`session:revoke`), `/admin/remove-user` (`user:delete`), `/admin/set-user-password` (`user:set-password`), `/admin/has-permission` (`userHasPermission`).
- The plugin also has an `after` hook on `/list-sessions` that filters out impersonated sessions.

### disabledPaths matching

- `BA-api` `onRequest`: `const disabledPaths = ctx.options.disabledPaths || []; const normalizedPath = normalizePathname(req.url, basePath); if (disabledPaths.includes(normalizedPath)) return new Response("Not Found", { status: 404 })`. So the match is an exact string match (`Array.includes`), not a prefix and not a pattern, on the path relative to `basePath`: write `/admin/ban-user`, not `/api/auth/admin/ban-user`.
- `normalizePathname` (`core:utils/url.mjs`) strips trailing slashes and the `basePath` prefix, so `/api/auth/admin/ban-user/` still matches `/admin/ban-user`. Case is not folded; query strings are ignored (it reads `URL.pathname`).
- A path with a parameter (e.g. `/admin/oauth2/resources/:identifier`) never equals a real request path, so parameterised routes cannot be closed with `disabledPaths`; each concrete path would have to be listed, which is impossible for `:identifier`.
- It only gates HTTP requests through the router. Server calls such as `auth.api.listUsers(...)` and in-process calls (`getJwks` read by oauth-provider) are unaffected. `disabledPaths` also hides the path from the OpenAPI plugin (`plugins/open-api/generator.mjs`).
- Closing every admin HTTP endpoint therefore means listing the 15 concrete paths above (plus the `/admin/oauth2/*` ones if they should not be reachable, with `/admin/oauth2/resources/:identifier*` impossible to close this way; those need `resourcePrivileges: () => false` and `clientPrivileges: () => false` as the gate).

## Differs from design

- Differs from design: the design expects the console's OAuth client to be created by code through the plugin. The plugin has no API for a fixed `client_id` (it generates one), so the client is inserted with the adapter (`oauthClient` plus `oauthClientResource` rows). Intent kept: created in code, idempotently, `client_id` `console`.
- Differs from design: "trusted client" (`cachedTrustedClients`) is a cache of the DB row, not a way to declare a client in code. Intent kept: `skipConsent: true` on the row.
- Differs from design: "no refresh token" is not a client switch. It follows from not requesting `offline_access`, so leave `offline_access` out of the provider's `scopes`. Intent kept.
- Differs from design: the JWT audience only appears when `resource` is sent in the authorize and token requests, and `enforcePerClientResources` (default true) also needs an `oauthClientResource` row. The console must send `resource`.
- Differs from design: `disabledPaths` is an exact-match list, so "close every admin endpoint" means the explicit list of `/admin/*` paths from the admin plugin (admin `oauth2` resource routes with `:identifier` cannot be closed this way). Intent kept: no admin endpoint is reachable over HTTP.
- Differs from design: the admin plugin has no impersonation switch, only the `impersonate` permission and `disabledPaths`. Intent kept.
