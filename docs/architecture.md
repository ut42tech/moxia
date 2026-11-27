# Architecture

- Status: Accepted, not implemented yet (the repo still has the earlier `apps/server` +
  `packages/shared` skeleton). ADR 0003 is Proposed until verified on headsets.
- Date: 2026-11-27
- Decisions: ADR 0003 (shared space), 0004 (Cloudflare), 0005 (monorepo layout),
  0006 (toolchain), 0007 (AI access), 0008 (protocol), 0009 (speech to text)
- Specs: 0001 (shared space), 0002 (rooms)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/architecture-dark.png">
  <img alt="moxia architecture diagram" src="images/architecture.png">
</picture>

The diagram's source is [`diagrams/architecture.src.html`](diagrams/architecture.src.html).

## What moxia is made of

moxia has three kinds of things, and the code is split the same way.

| Concept         | Owns                                                         | Does                                                                                                | Lives in                                                     |
| --------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Room**        | its participants, the room log, the session's shared objects | admits and drops participants, records utterances, broadcasts state, decides who holds which object | `services/room`, one Durable Object per room                 |
| **Participant** | head and hand poses, the object it holds, its connection     | streams its poses, grabs and moves shared objects                                                   | inside its Room (not a separate object)                      |
| **User**        | id, profile, a reference to its agent                        | nothing yet                                                                                         | a row in D1                                                  |
| **Agent**       | the user's traits and memory                                 | reads the conversation, decides whether and what to show, returns presentation intents              | `services/agent`, one Agent (Cloudflare Agents SDK) per user |

- A **User** joins a **Room** and becomes a **Participant** there. Poses only make sense
  in the room's coordinates, so they belong to the Room, not to the User.
- A User has one **Agent** (possibly more later). The agent belongs to the user, not to
  the room: it outlives the room and can be reached from any client.
- "Space" in code always means a coordinate space (e.g. the WebXR shared space). The moxia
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
   summary to its user only", "share this image with everyone", "stay quiet". The client
   decides _where and how_ (a panel near the speaker, an image between people). The same
   agent then works for every client.
2. **Room and agent talk through events, not synchronous calls.** The room emits
   "utterance added", "participant joined"; the agent reacts at its own pace and sends back
   intents. A slow model never blocks the room. Generation runs alongside the conversation.
3. **One owner per piece of data.** The room owns the room log. The agent
   owns only its own memory (digests, notes). Nothing is stored in both.
4. **Poses are in room coordinates.** A co-located MR client uses the session's shared space
   as room coordinates (ADR 0003); a future remote VR client places its user into the same
   room coordinates.
5. **Public is synced, private is not.** The room owns and broadcasts public content.
   Private content lives only in its user's client; the room passes private intents to that
   client and nowhere else.
6. **Clients never hold API keys.** All model calls go through services.

## Layout

```
apps/                one directory per experience × runtime (ADR 0005)
  mr-web/            co-located MR on WebXR (IWSDK)        ← first app
  console/           operator console                       (later)
services/            one Cloudflare Worker per domain object (ADR 0005)
  room/              Room Durable Object, client WebSocket endpoint
  agent/             per-user Agent
packages/
  protocol/          wire messages as Zod schemas (ADR 0008)
  room-client/       connect to a room, keep state in sync; no rendering (later, when a
                     second app needs it — until then it lives in mr-web)
```

Future apps follow the same naming: `vr-web` (remote VR), `mr-unity`, `mr-visionos`,
`desktop-web`. Each is a separate app; there is no mode switch inside an app. Code two apps
share moves to `packages/` when the second app appears, not before.

## Data flow (first app)

```
mr-web ──WebSocket──▶ room (Worker → Room DO) ──events──▶ agent (Worker → Agent per user)
   ▲                         │  ▲                                  │
   └──── state, intents ─────┘  └────────── intents ───────────────┘
                             │
                             ├──▶ D1 (users, rooms), R2 (generated images)
                             └──▶ Cloudflare AI Gateway ──▶ STT / LLM / image models
```

1. The user picks or creates a room in `mr-web` (room list from `room`, backed by D1).
   `mr-web` opens a WebSocket to `room`, which routes it to that room's Durable Object,
   then gets the shared-space UUID (ADR 0003) to place public content.
2. Poses and object edits go to the Room DO and are broadcast to the other participants.
3. Speech is captured on each headset and streamed to the room, which transcribes it
   through the AI Gateway (ADR 0009). The room appends utterances to the room log and
   emits events to each participant's agent.
4. The agent calls models through the AI Gateway and returns intents to the room, which
   forwards them to the right clients. Private intents go to their user only.

## Migration from the skeleton

The repo still has `apps/server` (Node + Hono), `packages/shared` and Biome. They are
replaced when implementation starts, in the order set by the implementation plan; until
then `AGENTS.md` describes the current skeleton plus the target layout. Which parts the
first plan builds (e.g. only `room` + `protocol` + `mr-web` for spec 0001, with `agent`
as an empty Worker) is decided in that plan.

## Deferred (YAGNI)

- `apps/console`. Room monitoring, log export, model switching, context editing, feature
  toggles, room and user management are expected later. Until then the room keeps its log
  in a form that can be exported, and export is a command.
- Separate `speech` and `media` services. Transcription and image generation start inside
  `room` and `agent`; they move out when they get heavy.
- Exposing agents outside moxia (e.g. over MCP), and memory beyond a short profile plus
  conversation digests.
- Non-TypeScript clients. The protocol already exports JSON Schema for them (ADR 0008).

## Open questions

- Speaker attribution: in one room every headset microphone hears every speaker. How the
  room avoids duplicate utterances and assigns speakers (loudness comparison, diarization,
  cross-checking streams) is undecided and needs a recording test on real headsets.
- Whether the Shared Spaces feature needs internet access (the cloud backend assumes the
  lab is online anyway).
