# moxia

Mixed-reality communication with personal AI agents. Co-located users wearing headsets each have their own AI agent, placed in the shared physical space, which helps them understand each other.

Built with [Immersive Web SDK](https://iwsdk.dev) (WebXR, Meta Quest).

> Work in progress. Part of a master's research project at Nagasaki University.

## Getting started

```sh
pnpm install
cp apps/server/.env.example apps/server/.env
pnpm dev
```

Requires Node.js 22.18+ and pnpm.

## Repository

| Path              | What                                       |
| ----------------- | ------------------------------------------ |
| `apps/client`     | IWSDK app                                  |
| `apps/server`     | Room sync and LLM calls                    |
| `packages/shared` | Protocol types shared by client and server |
| `docs/specs`      | Feature specs                              |
| `docs/adr`        | Architecture decision records              |

## License

[MIT](./LICENSE)
