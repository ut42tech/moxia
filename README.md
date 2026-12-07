# Moxia

Mixed-reality communication with personal AI agents. People wearing headsets in the same
room each have their own AI agent. The agents follow the conversation and show summaries,
images and other help, either to their own user or to everyone in the room.

Built with [Immersive Web SDK](https://iwsdk.dev) (WebXR, Meta Quest) and Cloudflare.

> Work in progress. Part of a master's research project at Nagasaki University. The
> architecture below is decided and every part runs. Working so far: passkey and device
> sign-in, rooms, a shared space across headsets, live speech captions with a room log,
> agent summaries in each user's window, and pictures each user's agent draws, which they
> share into the room as panels everyone can move ([`docs/specs`](docs/specs)). Agent
> memory is not built yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.png">
  <img alt="Moxia architecture: clients on the left reach Cloudflare. The console in a computer browser calls the api Worker (Hono) as an operator; mr-web in Quest Browser (Shared Spaces) connects to api and signs in to the auth Worker (Better Auth, its own D1) with a device code; account-web in a phone or computer browser approves sign-in with a passkey. api keeps users in its own D1, reads the room list from the room's D1, and routes clients to a Room Durable Object (participant, speech, shared objects, room log; its own D1 for rooms, the log and items). Speech streams to Deepgram Nova-3 through Deepgram's API. The room exchanges events and intents with the user's Agent Durable Object (Agents SDK, AI SDK), which keeps its outputs in its own D1, searches memory in Vectorize, starts Workflows, and calls models through AI Gateway: GPT-6.2 Sol from OpenAI thinks, Jev from TypeSafe decides, GPT Image 2.6 draws and EmbeddingGemma 2 on Workers AI embeds. Workflows also call models through AI Gateway, store images in R2, write memories to the agent's D1 and their vectors to Vectorize. Below: the MR client stack (IWSDK, Three.js, UIKit, HTML in Canvas), the web UI stack (React, Tailwind CSS, shadcn/ui), CI/CD (Workers Builds with cf deploy, GitHub, GitHub Actions), the toolchain (pnpm, TypeScript, Zod, cf, Playwright) and Vite+ from VoidZero (Vite, Vitest, Rolldown, Oxlint, Oxfmt)." src="docs/images/architecture.png">
</picture>

## How it works

- **Room**: one ongoing discussion, like a chat thread. Users pick a room before they
  join. It keeps its log (the conversation, and what was generated and shared) for good.
  Objects placed in the space last only for the session.
- **Shared space**: headsets in one physical room share a coordinate space through Quest
  Browser's Shared Spaces, so everyone sees shared content at the same spot.
- **Agent**: each user has one. It reads the room's conversation and returns what to show
  and for whom. It does not know about XR; the client decides where to place things.
- **Live state and the record**: only rooms and agents are Durable Objects. Everything that
  is kept (users, rooms, the conversation, agent memory) lives in D1.
- **Memory**: each agent remembers its user across rooms (a profile and searchable
  long-term memories). Users can see, delete and pause it.
- **Sign-in**: no passwords. Accounts have passkeys; a headset shows a code that its user
  approves with a passkey on a phone or computer.
- **Public and private**: content is either seen by everyone in the room or only by its
  user. The room syncs public content; private content stays in its user's client.

Details: [`docs/architecture.md`](docs/architecture.md).

## Stack

| Part                | Choice                                                                | Decision                                                                                                             |
| ------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Client              | IWSDK on WebXR, in Quest Browser                                      | [ADR 0001](docs/adr/0001-use-iwsdk.md)                                                                               |
| Co-location         | Quest Browser Shared Spaces (experimental)                            | [ADR 0003](docs/adr/0003-shared-space-via-quest-browser.md)                                                          |
| Backend             | Cloudflare Workers, Durable Objects, Agents SDK, D1, R2               | [ADR 0004](docs/adr/0004-backend-on-cloudflare.md)                                                                   |
| Repository          | pnpm monorepo: `apps/`, `services/`, `packages/`                      | [ADR 0005](docs/adr/0005-monorepo-layout.md)                                                                         |
| Toolchain           | Vite+ (Vite, Vitest, Oxlint, Oxfmt), TypeScript                       | [ADR 0006](docs/adr/0006-toolchain-vite-plus.md)                                                                     |
| Models              | AI SDK through Cloudflare AI Gateway                                  | [ADR 0007](docs/adr/0007-ai-sdk-and-cloudflare-ai-gateway.md)                                                        |
| Protocol            | Zod schemas, exported as JSON Schema                                  | [ADR 0008](docs/adr/0008-protocol-zod.md)                                                                            |
| Speech to text      | Deepgram Nova-3 (Japanese) from Deepgram's API, streamed by the room  | [ADR 0009](docs/adr/0009-speech-to-text-deepgram-nova-3.md), [ADR 0026](docs/adr/0026-speech-from-deepgram-api.md)   |
| Live state and data | Durable Objects for rooms and agents; D1 for everything kept          | [ADR 0010](docs/adr/0010-durable-objects-and-data-placement.md)                                                      |
| CI/CD               | GitHub Actions for checks, Workers Builds for deploys                 | [ADR 0011](docs/adr/0011-ci-cd.md)                                                                                   |
| Long jobs           | Workflows started by agents (images, writing memories)                | [ADR 0013](docs/adr/0013-background-work-workflows.md)                                                               |
| Realtime            | One WebSocket per client to its room; no voice relay co-located       | [ADR 0014](docs/adr/0014-realtime-websocket-to-room.md)                                                              |
| Agent memory        | D1 is the record, Vectorize the index, embeddings on Workers AI       | [ADR 0015](docs/adr/0015-agent-memory-d1-and-vectorize.md)                                                           |
| Sign-in             | Better Auth in its own Worker; passkeys and device codes              | [ADR 0012](docs/adr/0012-auth-service-passkeys-device-flow.md)                                                       |
| Sign-in pages       | `apps/account-web` on the auth host; web apps sign in by redirect     | [ADR 0018](docs/adr/0018-account-web-on-auth-host.md), [ADR 0031](docs/adr/0031-console-sign-in-and-operators.md)    |
| Hosts               | Each service on its own host; apps are static files                   | [ADR 0016](docs/adr/0016-service-hosts.md)                                                                           |
| Room ↔ agent        | Durable Object bindings both ways, no open connection                 | [ADR 0017](docs/adr/0017-room-agent-bindings.md)                                                                     |
| Web apps            | React, Tailwind CSS, shadcn/ui for account-web and the console        | [ADR 0019](docs/adr/0019-web-apps-react-tailwind-shadcn.md)                                                          |
| Models per job      | Jev decides; OpenAI thinks and draws; EmbeddingGemma 2 embeds         | [ADR 0020](docs/adr/0020-models-per-job.md)                                                                          |
| Cloudflare CLI      | `cf` and `cloudflare.config.ts`                                       | [ADR 0021](docs/adr/0021-cloudflare-cli-cf.md)                                                                       |
| mr-web pages        | React pages before mixed reality; shared UI in `packages/ui`          | [ADR 0022](docs/adr/0022-mr-web-flat-pages-react.md)                                                                 |
| Domain              | `app.`, `api.` and `auth.moxia.dev`                                   | [ADR 0023](docs/adr/0023-moxia-dev-domain.md)                                                                        |
| Databases           | One D1 database per writing service                                   | [ADR 0024](docs/adr/0024-d1-per-writing-service.md)                                                                  |
| End-to-end tests    | Playwright with virtual passkeys, locally and in production           | [ADR 0025](docs/adr/0025-end-to-end-tests.md)                                                                        |
| Panels in MR        | UIKit for what is operated; HTML-in-Canvas only draws text            | [ADR 0027](docs/adr/0027-html-panels-with-html-in-canvas.md), [ADR 0030](docs/adr/0030-uikit-operates-html-draws.md) |
| Typeface            | LINE Seed JP on the web and in MR; UIKit atlas generated by the build | [ADR 0032](docs/adr/0032-line-seed-typeface.md)                                                                      |
| Agent outputs       | What an agent makes is kept in the agent's scope                      | [ADR 0028](docs/adr/0028-agent-outputs-in-the-agents-scope.md)                                                       |
| Input in MR         | No rays: press with a fingertip, grab with a pinch                    | [ADR 0029](docs/adr/0029-no-rays-in-immersive-sessions.md)                                                           |

## Infrastructure

Where each part runs, as designed: the apps people open, the services and live rooms behind
them, where each keeps its records, the AI it calls, and how code reaches production. Its source is
[`docs/diagrams/infrastructure.src.html`](docs/diagrams/infrastructure.src.html).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/infrastructure-dark.png">
  <img alt="Moxia infrastructure as designed, on Cloudflare. People: an operator, a headset (Quest 3, Quest Browser) and a phone or PC. Static apps: the operator console on its own host, the headset app on app.moxia.dev and the sign-in pages on auth.moxia.dev. Services: the API on api.moxia.dev (Hono) with user profiles in D1, and Accounts (Better Auth, with a daily cleanup cron) with account records in D1; the headset app reaches the API over HTTPS and a WebSocket and Accounts with a device code, the sign-in pages reach Accounts on the same host, and the console reads rooms through the API. Live state and jobs: the API joins clients to Rooms (one Durable Object per room), which keep room records in D1 (the API reads the room list there) and stream audio to Deepgram for speech to text; rooms exchange events and intents with Agents (one Durable Object per agent), which keep agent records in D1, start long jobs as Workflows, and call models through AI Gateway: OpenAI thinks and draws, TypeSafe Jev decides and Workers AI embeds. Workflows write vectors to Vectorize and images to R2. Workers Logs and per-Worker secrets sit beside them. Below, build, ship and operate: local dev with pnpm dev over HTTPS, push to GitHub, GitHub Actions checks pull requests and main, Workers Builds deploys main with cf deploy, Playwright runs end-to-end tests against production, and the operator uses the cf CLI for secrets, D1 and invites." src="docs/images/infrastructure.png">
</picture>

## Repository

Layout (see [`docs/architecture.md`](docs/architecture.md)):

| Path                | What                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `apps/mr-web`       | Co-located MR client (IWSDK)                                        |
| `apps/account-web`  | Sign-in pages on the auth host (first passkey, device approval)     |
| `apps/console`      | Operator console: accounts, invites, operators                      |
| `services/auth`     | Auth Worker (Better Auth): accounts, passkeys, device sign-in       |
| `services/api`      | Entry Worker (Hono): room list, routes clients to their room        |
| `services/room`     | Room Durable Object: participants, speech, shared objects, room log |
| `services/agent`    | Agent Durable Objects                                               |
| `packages/protocol` | Wire messages as Zod schemas; contracts between services            |
| `packages/ui`       | shadcn/ui components and the Tailwind theme for the React apps      |
| `e2e`               | End-to-end tests (Playwright), two users in rooms                   |
| `docs/specs`        | Feature specs                                                       |
| `docs/adr`          | Architecture decision records                                       |

## Getting started

Requires Node.js 26 (see `.node-version`; 24+ works) and pnpm.

```sh
pnpm install
pnpm check && pnpm test
```

### Local development

The dev servers use HTTPS, which WebXR needs. Their certificates come from one local
[mkcert](https://github.com/FiloSottile/mkcert) root CA, created by `vite-plugin-mkcert` on
the first `pnpm dev` (in `~/.vite-plugin-mkcert/`).

1. Put the secrets in `.dev.vars` files (git-ignored, 32+ characters each where noted,
   e.g. `openssl rand -base64 32`): `BETTER_AUTH_SECRET` and `OPERATOR_TOKEN` in
   `services/auth/.dev.vars`; `TICKET_SECRET` and `DEEPGRAM_API_KEY` in
   `services/api/.dev.vars` (room and agent run inside api's dev server and read only this
   file). Then apply the local databases once, and again after pulling a new migration:
   `pnpm --filter @moxia/auth db:migrate:local`, and the same for `@moxia/room` and
   `@moxia/agent`. The agent's language model is remote even in development, so it needs
   a Cloudflare login.
2. Run `pnpm dev`. This starts mr-web on `:8081`, api on `:8787` (room and agent run
   inside it), auth on `:8788`, account-web on `:8789`, and the console on `:8790`. In development, api and auth
   accept mr-web from `localhost` and from this machine's LAN addresses.
3. Create a user and print an invite link for their first passkey with
   `pnpm --filter @moxia/auth invite --email <address> --name <name>`, and open it. After
   registering, `pnpm --filter @moxia/auth appoint --email <address>` makes that account an
   operator; `pnpm --filter @moxia/auth console-client` creates the console's OAuth client
   (run it once locally); then open `https://localhost:8790`.
4. On the desktop, open `https://localhost:8081`, approve its device code with the
   passkey, and pick a room.
5. On a headset in developer mode, install `~/.vite-plugin-mkcert/rootCA.pem` as a trusted
   certificate once. Then open `https://<LAN address>:8081` in Quest Browser.

End-to-end tests run against a running `pnpm dev` with `pnpm e2e`.

## License

[MIT](./LICENSE)
