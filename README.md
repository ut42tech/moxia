# moxia

Mixed-reality communication with personal AI agents. People wearing headsets in the same
room each have their own AI agent. The agents follow the conversation and show summaries,
images and other help, either to their own user or to everyone in the room.

Built with [Immersive Web SDK](https://iwsdk.dev) (WebXR, Meta Quest) and Cloudflare.

> Work in progress. Part of a master's research project at Nagasaki University. The
> architecture below is decided, and every part runs and is wired, but none has features
> yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.png">
  <img alt="moxia architecture: three clients on the left reach Cloudflare. The console in a computer browser calls the api Worker (Hono) as an operator; mr-web in Quest Browser (Shared Spaces) connects to api and signs in to the auth Worker (Better Auth, its own D1) with a device code; account-web in a phone or computer browser approves sign-in with a passkey. api checks the session and routes clients to a Room DO (participant, speech, shared objects, room log), which exchanges events and intents with the user's Agent DO (Agents SDK, AI SDK). Through AI Gateway, speech goes to Deepgram Nova-3 on Workers AI, decisions to Jev from TypeSafe, thinking to OpenAI GPT-6.2 Sol, images to OpenAI GPT Image 2.6, and memory text to EmbeddingGemma 2 on Workers AI. The agent starts Workflows for images and memories; D1 stores users, rooms, the log and memory, Vectorize indexes memory, and R2 stores images. Below: the MR client stack (IWSDK, Three.js, UIKit), the web UI stack (React, Tailwind CSS, shadcn/ui), CI/CD (Workers Builds with cf deploy, GitHub, GitHub Actions), the toolchain (pnpm, TypeScript, Zod, cf) and Vite+ from VoidZero (Vite, Vitest, Rolldown, Oxlint, Oxfmt)." src="docs/images/architecture.png">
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

| Part                | Choice                                                            | Decision                                                                  |
| ------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Client              | IWSDK on WebXR, in Quest Browser                                  | [ADR 0001](docs/adr/0001-use-iwsdk.md)                                    |
| Co-location         | Quest Browser Shared Spaces (experimental)                        | [ADR 0003](docs/adr/0003-shared-space-via-quest-browser.md) (Proposed)    |
| Backend             | Cloudflare Workers, Durable Objects, Agents SDK, D1, R2           | [ADR 0004](docs/adr/0004-backend-on-cloudflare.md)                        |
| Repository          | pnpm monorepo: `apps/`, `services/`, `packages/`                  | [ADR 0005](docs/adr/0005-monorepo-layout.md)                              |
| Toolchain           | Vite+ (Vite, Vitest, Oxlint, Oxfmt), TypeScript                   | [ADR 0006](docs/adr/0006-toolchain-vite-plus.md)                          |
| Models              | AI SDK through Cloudflare AI Gateway                              | [ADR 0007](docs/adr/0007-ai-sdk-and-cloudflare-ai-gateway.md)             |
| Protocol            | Zod schemas, exported as JSON Schema                              | [ADR 0008](docs/adr/0008-protocol-zod.md)                                 |
| Speech to text      | Deepgram Nova-3 (Japanese) on Workers AI, streamed from the room  | [ADR 0009](docs/adr/0009-speech-to-text-deepgram-nova-3.md)               |
| Live state and data | Durable Objects for rooms and agents; D1 for everything kept      | [ADR 0010](docs/adr/0010-durable-objects-and-data-placement.md)           |
| CI/CD               | GitHub Actions for checks, Workers Builds for deploys             | [ADR 0011](docs/adr/0011-ci-cd.md)                                        |
| Long jobs           | Workflows started by agents (images, writing memories)            | [ADR 0013](docs/adr/0013-background-work-workflows.md)                    |
| Realtime            | One WebSocket per client to its room; no voice relay co-located   | [ADR 0014](docs/adr/0014-realtime-websocket-to-room.md)                   |
| Agent memory        | D1 is the record, Vectorize the index, embeddings on Workers AI   | [ADR 0015](docs/adr/0015-agent-memory-d1-and-vectorize.md)                |
| Sign-in             | Better Auth in its own Worker; passkeys and device codes          | [ADR 0012](docs/adr/0012-auth-service-passkeys-device-flow.md) (Proposed) |
| Sign-in pages       | `apps/account-web` on the auth host; web apps sign in by redirect | [ADR 0018](docs/adr/0018-account-web-on-auth-host.md)                     |
| Hosts               | Each service on its own host; apps are static files               | [ADR 0016](docs/adr/0016-service-hosts.md)                                |
| Room ↔ agent        | Durable Object bindings both ways, no open connection             | [ADR 0017](docs/adr/0017-room-agent-bindings.md)                          |
| Web apps            | React, Tailwind CSS, shadcn/ui for account-web and the console    | [ADR 0019](docs/adr/0019-web-apps-react-tailwind-shadcn.md)               |
| Models per job      | Jev decides; OpenAI thinks and draws; EmbeddingGemma 2 embeds     | [ADR 0020](docs/adr/0020-models-per-job.md)                               |
| Cloudflare CLI      | `cf` and `cloudflare.config.ts`                                   | [ADR 0021](docs/adr/0021-cloudflare-cli-cf.md) (Proposed)                 |

## Repository

Layout (see [`docs/architecture.md`](docs/architecture.md)):

| Path                | What                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `apps/mr-web`       | Co-located MR client (IWSDK)                                        |
| `services/auth`     | Auth Worker (Better Auth): accounts, passkeys, device sign-in       |
| `services/api`      | Entry Worker (Hono): room list, routes clients to their room        |
| `services/room`     | Room Durable Object: participants, speech, shared objects, room log |
| `services/agent`    | Agent Durable Objects                                               |
| `packages/protocol` | Wire messages as Zod schemas; contracts between services            |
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

1. Copy `services/api/.dev.vars.example` and `services/auth/.dev.vars.example` to
   `.dev.vars` in the same folders. Put your machine's LAN address in `ALLOWED_ORIGINS`
   (for example `https://192.168.0.10:8081`).
2. Run `pnpm dev`. This starts mr-web on `:8081`, api on `:8787` (room and agent run
   inside it), and auth on `:8788`.
3. On the desktop, open `https://localhost:8081`. A status box in the corner shows whether
   api, auth and a room answer.
4. On a headset in developer mode, install `~/.vite-plugin-mkcert/rootCA.pem` as a trusted
   certificate once. Then open `https://<LAN address>:8081` in Quest Browser.

## License

[MIT](./LICENSE)
