# moxia

Mixed-reality communication with personal AI agents. People wearing headsets in the same
room each have their own AI agent. The agents follow the conversation and show summaries,
images and other help, either to their own user or to everyone in the room.

Built with [Immersive Web SDK](https://iwsdk.dev) (WebXR, Meta Quest) and Cloudflare.

> Work in progress. Part of a master's research project at Nagasaki University. The
> architecture below is decided; implementation has not started yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.png">
  <img alt="moxia architecture: inside each headset, apps/mr-web (room list, microphone, room connection, public and private views, SharedSpace on Quest Browser Shared Spaces); on Cloudflare, services/room (room Worker, Room DO with room log, participants, session objects, STT streams, alignment check, auto title) and services/agent (agent, memory, AI SDK), with static assets, R2, D1, AI Gateway and Deepgram Nova-3; model providers; the monorepo and its tooling; environments; and the architecture rules." src="docs/images/architecture.png">
</picture>

## How it works

- **Room**: one ongoing discussion, like a chat thread. Users pick a room before they
  join. It keeps its log (the conversation, and what was generated and shared) for good.
  Objects placed in the space last only for the session.
- **Shared space**: headsets in one physical room share a coordinate space through Quest
  Browser's Shared Spaces, so everyone sees shared content at the same spot.
- **Agent**: each user has one. It reads the room's conversation and returns what to show
  and for whom. It does not know about XR; the client decides where to place things.
- **Public and private**: content is either seen by everyone in the room or only by its
  user. The room syncs public content; private content stays in its user's client.

Details: [`docs/architecture.md`](docs/architecture.md).

## Stack

| Part           | Choice                                                           | Decision                                                               |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Client         | IWSDK on WebXR, in Quest Browser                                 | [ADR 0001](docs/adr/0001-use-iwsdk.md)                                 |
| Co-location    | Quest Browser Shared Spaces (experimental)                       | [ADR 0003](docs/adr/0003-shared-space-via-quest-browser.md) (Proposed) |
| Backend        | Cloudflare Workers, Durable Objects, Agents SDK, D1, R2          | [ADR 0004](docs/adr/0004-backend-on-cloudflare.md)                     |
| Repository     | pnpm monorepo: `apps/`, `services/`, `packages/`                 | [ADR 0005](docs/adr/0005-monorepo-layout.md)                           |
| Toolchain      | Vite+ (Vite, Vitest, Oxlint, Oxfmt), TypeScript                  | [ADR 0006](docs/adr/0006-toolchain-vite-plus.md)                       |
| Models         | AI SDK through Cloudflare AI Gateway                             | [ADR 0007](docs/adr/0007-ai-sdk-and-cloudflare-ai-gateway.md)          |
| Protocol       | Zod schemas, exported as JSON Schema                             | [ADR 0008](docs/adr/0008-protocol-zod.md)                              |
| Speech to text | Deepgram Nova-3 (Japanese) on Workers AI, streamed from the room | [ADR 0009](docs/adr/0009-speech-to-text-deepgram-nova-3.md)            |

## Repository

Target layout (see [`docs/architecture.md`](docs/architecture.md)):

| Path                | What                                           |
| ------------------- | ---------------------------------------------- |
| `apps/mr-web`       | Co-located MR client (IWSDK)                   |
| `services/room`     | Room Durable Object and the clients' WebSocket |
| `services/agent`    | One agent per user                             |
| `packages/protocol` | Wire messages as Zod schemas                   |
| `docs/specs`        | Feature specs                                  |
| `docs/adr`          | Architecture decision records                  |

The repository still holds the earlier skeleton (`apps/server`, `packages/shared`, Biome).
It is replaced when implementation starts.

## Getting started

Requires Node.js 22.18+ and pnpm.

```sh
pnpm install
pnpm typecheck && pnpm check
```

## License

[MIT](./LICENSE)
