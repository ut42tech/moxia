# Architecture

- Status: Accepted. The layout below exists, and every part runs and is wired. Sign-in
  (spec 0003) and the room list (spec 0002) work, co-located headsets share one space
  (spec 0001), speech becomes captions and the room log (spec 0005), and a user's agent
  summarizes the conversation for that user on request (spec 0009); other features are
  being added.
- Date: 2026-12-05
- Decisions: ADR 0003 (shared space), 0004 (Cloudflare), 0005 (monorepo layout),
  0006 (toolchain), 0007 (AI access), 0008 (protocol), 0009 (speech to text),
  0010 (Durable Objects and data placement), 0011 (CI/CD), 0012 (auth service),
  0013 (Workflows for long jobs), 0014 (realtime transport), 0015 (agent memory),
  0016 (service hosts), 0017 (room ↔ agent bindings), 0018 (sign-in pages),
  0019 (web apps), 0020 (models per job), 0021 (`cf` CLI), 0022 (`mr-web`'s flat pages), 0023 (`moxia.dev` hosts),
  0024 (one D1 per writing service), 0025 (end-to-end tests), 0026 (speech from Deepgram's API), 0027 (HTML text panels),
  0028 (what an agent makes), 0029 (no rays in immersive sessions), 0030 (UIKit operates,
  HTML draws)
- Specs: 0001 (shared space), 0002 (rooms), 0003 (users and sign-in), 0004 (agent memory),
  0005 (speech captions and the room log), 0009 (agent summary)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/architecture-dark.png">
  <img alt="Moxia architecture diagram" src="images/architecture.png">
</picture>

The diagram's source is [`diagrams/architecture.src.html`](diagrams/architecture.src.html).

## What Moxia is made of

Moxia has four kinds of things, and the code is split the same way (ADR 0010).

| Concept         | Owns                                                                        | Does                                                                                                               | Lives in                                                    |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Room**        | its participants, the session's shared objects, the room log                | admits and drops participants, broadcasts state, decides who holds which object, records utterances, titles itself | `services/room`, one Durable Object per room                |
| **Participant** | head and hand poses, the object it holds, its connection, its speech stream | streams its poses and audio, grabs and moves shared objects                                                        | a class inside its Room DO                                  |
| **User**        | id, display name, passkeys and sessions; profile, a reference to its agent  | signs in (ADR 0012, 0018)                                                                                          | identity in `services/auth`'s D1; profile in D1 via `api`   |
| **Agent**       | its profile, long-term memories, outputs                                    | reads the conversation, decides whether and what to show, returns presentation intents, remembers after a room     | `services/agent`, one Durable Object per agent (Agents SDK) |

- A **User** joins a **Room** and becomes a **Participant** there. Poses only make sense
  in the room's coordinates, so they belong to the Room, not to the User.
- A User is an account in `services/auth`, the only service that handles credentials.
  Accounts have passkeys and no passwords; headsets sign in with a device code approved on
  a phone or computer (spec 0003). Other services know a user only by its id.
- An Agent's memory has three layers (ADR 0015): the current room's conversation (read
  from the room, not copied), a short profile always in its prompt, and long-term memories
  in D1, searched through a Vectorize index. The user can see, delete and pause it
  (spec 0004).
- A User has one **Agent** (possibly more later). The agent belongs to the user, not to
  the room: it outlives the room and can be reached from any client.
- "Space" in code always means a coordinate space (e.g. the WebXR shared space). The Moxia
  concept is called **Room**: one ongoing discussion, like a chat thread (spec 0002). A
  room has its own id, is listed in D1, and is picked by users before they join. It
  outlives sessions; the shared space does not. In each session, the room's public content
  is placed in that session's shared space, whose UUID is used only for coordinates.
- Content is either **public** (seen by everyone in the room) or **private** (seen only by
  its user). There is nothing in between.
- A room keeps its **log** (the conversation, and what was generated and shared) for good.
  Objects placed in the space last only for the session: the room clears them when the
  last participant leaves, and the next session starts with an empty space.
- Rooms are never deleted by regular users, because their logs are kept. Removing a room
  is an operator action.

## Rules that keep the parts separate

1. **The agent does not know about XR.** It returns _what_ and _for whom_: "show this
   summary to its user only", "propose sharing this image with everyone", "stay quiet". The client
   decides _where and how_ (a panel near the speaker, an image between people). The same
   agent then works for every client.
2. **Room and agent talk through events, not synchronous calls.** The room emits
   "utterance added", "participant joined"; the agent reacts at its own pace and sends back
   intents. A slow model never blocks the room. Generation runs alongside the conversation.
   Each side calls the other through a Durable Object binding; nothing stays connected
   (ADR 0017).
3. **One owner per piece of data.** The room owns the room log. The agent
   owns only its own memory (digests, notes) and what it makes for its user (outputs).
   Nothing is stored in both. Each D1 table has one writing service (ADR 0010). The room's
   state and log are public; what an agent makes for its user is kept by the agent
   (ADR 0028).
   Picture files in R2 are written once and owned through references: a gallery row in
   the agent's scope, a share row in the room's log (ADR 0028).
4. **Durable Objects only for live coordination.** The Room DO and Agent DOs hold live
   state; everything kept goes to D1 and R2, so it can be listed and exported across rooms.
5. **Poses are in room coordinates.** A co-located MR client uses the session's shared space
   as room coordinates (ADR 0003); a future remote VR client places its user into the same
   room coordinates.
6. **Public is synced, private is not.** The room owns and broadcasts public content.
   Private content is never in the room's state or log; it lives in its user's client and
   in what that user's agent keeps (ADR 0028). The room relays private messages to that
   user's clients and nowhere else, and keeps none of them.
7. **An agent makes nothing public on its own.** Its public intent is a proposal that goes
   to its user's client first; the room broadcasts it only after the user approves it. A
   user may turn on auto mode (off by default): the agent then shares without asking what
   it judges safe to share, and still asks for the rest. Deciding and generating stay
   autonomous; what others see is the user's choice, so an agent's action is never shown
   to others as if its user had done it.
8. **Clients never hold API keys.** All model calls go through services.
9. **Every service has its own host; apps are static files.** All clients call the same
   `api` (ADR 0016). The one exception is `account-web`, which shares the auth host because
   its pages use passkeys (ADR 0018).
10. **Only `auth` handles credentials.** Other services check sessions through `auth` and
    never see a passkey. A room is joined with a short-lived ticket from `api`, so the
    session token never appears in a WebSocket URL. Headsets sign in with a device code; web
    apps on other hosts sign in by redirect to `account-web` (ADR 0018).

## Layout

```
apps/                one directory per experience × runtime (ADR 0005)
  mr-web/            co-located MR on WebXR (IWSDK); its flat pages (sign-in, room list)
                     in React (ADR 0022)                    ← first app
  account-web/       sign-in pages on the auth host: invites, device approval (ADR 0018)
  console/           operator console; signs in by redirect to account-web (later)
                     account-web and console: React, Tailwind CSS, shadcn/ui (ADR 0019)
services/            Cloudflare Workers (ADR 0005, 0010)
  auth/              auth Worker (Better Auth): accounts, passkeys, device sign-in
  api/               entry Worker (Hono): checks sessions, room list, routes WebSockets
  room/              Room Durable Object: participants, speech, shared objects, room log
  agent/             Agent Durable Objects
packages/
  protocol/          wire messages as Zod schemas (ADR 0008); `./rpc` holds the
                     TypeScript contracts between services (ADR 0017)
  ui/                shadcn/ui components and the Tailwind theme, shared by the React
                     apps (ADR 0022)
  room-client/       connect to a room, keep state in sync; no rendering (later, when a
                     second app needs it — until then it lives in mr-web)
```

Future apps follow the same naming: `vr-web` (remote VR), `mr-unity`, `mr-visionos`,
`desktop-web`. Each is a separate app; there is no mode switch inside an app. Code two apps
share moves to `packages/` when the second app appears, not before.

## Data flow (first app)

Hosts (ADR 0016, 0018, 0023): `mr-web` at `app.moxia.dev`, `api` at `api.moxia.dev`,
`auth` at `auth.moxia.dev/api/*` and `account-web` on the rest of that host. `room`
and `agent` are reached only through bindings.

```
phone or computer ──HTTPS──▶ account-web (static, auth host) ──same origin──┐
                                                                            ▼
mr-web ──HTTPS──▶ auth (Worker, Better Auth) ──▶ D1 moxia-auth (accounts, passkeys, sessions)
   │                  ▲ service binding: AuthService checks session
   ├────HTTPS───▶ api (Worker, Hono) ──▶ D1 moxia-api (users); reads moxia-room
   │                  │ routes the WebSocket upgrade
   └────WebSocket─────▼
                 Room DO ──events──▶ Agent DO ──▶ AI Gateway ──▶ Jev (decisions), OpenAI (language, images)
                  │  ▲ │   ◀─intents──    │
                  │  │ └──▶ D1 moxia-room (rooms, utterances, shared items)   └──▶ D1 moxia-agent (agent_outputs, agent_images; agent memory later), R2 (images/)
                  │  └──── state, captions, intents to clients
                  └──▶ Deepgram Nova-3 (one stream per open microphone)

Agent DO ──starts──▶ Workflows (image generation, writing memories) ──▶ R2, D1, Vectorize
```

1. The headset signs in with a device code that its user approves with a passkey on
   `account-web`'s approval page on a phone or computer, and keeps the session token `auth`
   returns (ADR 0012, 0018).
2. The user picks or creates a room in `mr-web`; the room list comes from `api`, backed by
   D1. `api` checks every request's session with `auth`. To join, `mr-web` gets a
   short-lived ticket from `api` and opens a WebSocket with it; `api` routes it to that
   room's Durable Object with the user's id, then the client gets the shared-space UUID
   (ADR 0003) to place public content.
3. Poses and object edits go to the Room DO and are broadcast to the other participants.
4. Speech is captured on each headset and streamed over the same WebSocket. The
   participant's speech stream in the Room DO transcribes it with Deepgram's API
   (ADR 0009, 0026). The room relays interim results as captions, writes final utterances to D1,
   and emits events to each participant's agent.
5. The agent calls models through the AI Gateway: a decision model (Jev) decides after each
   utterance whether to act, what to do and for whom; only then a language model writes
   summaries and answers, and an image model draws (ADR 0020). It returns intents to the
   room, which
   forwards them to the right clients. Private intents go to their user only; public intents
   go to their user as a proposal and reach everyone once approved (rule 7). Quick calls
   stream from the agent; long jobs (images, writing memories) run as Workflows
   (ADR 0013). Long-term memories are searched with a tool when the conversation needs
   them (ADR 0015).
6. Everything travels over one WebSocket per client to its room. There is no voice relay
   between co-located users; remote clients would use Cloudflare Realtime (ADR 0014).

## Deployment

Where each part runs, as designed (ADR 0004, 0011, 0013, 0015, 0016, 0018, 0020, 0023,
0024, 0025): apps, services, Durable Objects and Workflows, their records, the AI they
call, and the path from a laptop to production. Each Worker's bindings are in its
`cloudflare.config.ts`. Its source is
[`diagrams/infrastructure.src.html`](diagrams/infrastructure.src.html).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/infrastructure-dark.png">
  <img alt="Moxia infrastructure as designed, on Cloudflare. People: an operator, a headset (Quest 3, Quest Browser) and a phone or PC. Static apps: the operator console on its own host, the headset app on app.moxia.dev and the sign-in pages on auth.moxia.dev. Services: the API on api.moxia.dev (Hono) with user profiles in D1, and Accounts (Better Auth, with a daily cleanup cron) with account records in D1; the headset app reaches the API over HTTPS and a WebSocket and Accounts with a device code, the sign-in pages reach Accounts on the same host, and the console reads rooms through the API. Live state and jobs: the API joins clients to Rooms (one Durable Object per room), which keep room records in D1 (the API reads the room list there) and stream audio to Deepgram for speech to text; rooms exchange events and intents with Agents (one Durable Object per agent), which keep agent records in D1, start long jobs as Workflows, and call models through AI Gateway: OpenAI thinks and draws, TypeSafe Jev decides and Workers AI embeds. Workflows write vectors to Vectorize and images to R2. Workers Logs and per-Worker secrets sit beside them. Below, build, ship and operate: local dev with pnpm dev over HTTPS, push to GitHub, GitHub Actions checks pull requests and main, Workers Builds deploys main with cf deploy, Playwright runs end-to-end tests against production, and the operator uses the cf CLI for secrets, D1 and invites." src="images/infrastructure.png">
</picture>

## Deferred (YAGNI)

- Building `apps/console`. Its place is decided (its own host, redirect sign-in through
  `account-web`, ADR 0018 and 0019); it is built when experiments need room monitoring and
  log export. Model switching, context editing, feature toggles, room and user management
  come later. Until then the room keeps its log in a form that can be exported, and export
  is a command.
- Separate `speech` and `media` services. Transcription and image generation start inside
  `room` and `agent` (images as Workflows); they move out when they get heavy.
- Exposing agents or their memory outside Moxia (e.g. over MCP).
- Voice and video for remote clients (Cloudflare Realtime, ADR 0014).
- Non-TypeScript clients. The protocol already exports JSON Schema for them (ADR 0008).

## Open questions

- Speaker attribution: in one room every headset microphone hears every speaker. For now
  each headset sends only its wearer's voice above a loudness threshold (spec 0005); whether
  that is enough, or the room must also drop duplicates, is decided from use on headsets.
- Whether the Shared Spaces feature needs internet access (the cloud backend assumes the
  lab is online anyway).
