# Agent summary on request: design

- Date: 2026-12-04
- Status: Draft (design, before the spec and the implementation plan)
- Related: spec 0005 (room log), spec 0008 (hand panel), spec 0004 (agent memory), ADR 0003,
  0007, 0010, 0013, 0015, 0017, 0020, 0022, 0024, `docs/architecture.md`

## Intent

A user who loses track of a discussion asks their own agent to catch them up. The agent
reads the room's conversation so far and writes a short summary that only that user sees:
what is being discussed now and how the conversation got there (who said what). The
summary streams in, so reading starts within a second or two.

This is the agent's first real feature, so it also builds the path every later agent
feature uses: a request reaches the user's agent, the agent reads the room log, calls a
model, keeps what it made, and streams it back to its user's client, which draws it as a
panel in mixed reality.

Agents acting without being asked (deciding after each utterance, ADR 0020) come later and
reuse this path. The request button is how this feature starts.

## Goals

- A button on the hand panel asks for a summary; a panel appears in front of the user,
  slightly below eye level, and the summary streams into it.
- Only the requesting user sees the panel and its content. Nothing changes for the others.
- The panel can be moved by grabbing a bar under it, and can be closed.
- Text on the panel is HTML laid out by the browser (Japanese, line breaking, any
  character), drawn into the scene with HTML-in-Canvas. Panels can later use the same
  React components and Tailwind theme as the flat pages (`@moxia/ui`).
- What the agent made is kept, in the agent's scope, with the room and times.
- Checked without a headset: Workers tests (agent with a mock model, room relay), unit
  tests (client state, input re-dispatch), and one end-to-end test in desktop Chromium.

## Non-goals

- The agent deciding by itself when to summarize (a later feature on this path).
- Rendering Markdown as rich text, and choosing the components for AI output (e.g. AI
  Elements). The first version shows the text as it streams, with line breaks kept. A
  follow-up picks the renderer, side by side, by look.
- Long-term memory (spec 0004), and sharing a summary with the room.
- Moving the hand panel from UIKit to HTML.

## Anti-goals

- Private content in the room. The room's state and log hold only what everyone in the room
  sees (see "Where things live").
- Hand-written replacements for what a library already does: ray intersection, dragging.
  (Texture upload is the one exception, see "Texture" below.)
- A slow or failed model call disturbing the room. Failure shows on the panel ("could not
  summarize"); the room carries on.

## Where things live

This feature settles a rule that `docs/architecture.md` leaves implicit:

- **The room is public.** Its live state and its log hold only what everyone in the room
  sees: utterances, and later, things someone shared. Two people in one room never see
  different room content.
- **The agent's scope is private.** What a user's agent makes for its user (summaries, later
  images) is kept by that agent, with the room it was made in and the times. It is separate
  from the agent's long-term memory (ADR 0015). Outputs are a plain record of what was
  made; memory is what the agent distils about its user after a room.
- **Sharing is pasting.** Making a private output public will copy it into the room as a
  shared item, attributed to the user who shared it (rule 7). Not in this feature.
- The room still relays private messages to their user's connections (rule 6). It forwards
  them and keeps nothing.

`docs/architecture.md` gets this as an amendment to rules 3 and 6, with an ADR for the
agent's outputs (below).

## Approaches

### How the summary gets back to the client

| Approach                                                                                                                                                                | Trade-off                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. The agent pushes chunks through the room** (chosen): the agent calls `RoomRpc.deliver(...)` with batched text deltas; the room forwards them to the user's sockets | Matches rule 2 (events both ways, nothing held open) and works unchanged when the agent acts by itself later. One RPC per batch (~every 150 ms) |
| B. The room calls the agent, which returns a `ReadableStream` the room pipes to the sockets                                                                             | Fewer calls, but the room holds a call open per request, and agent-initiated output would need a second path                                    |
| C. The client talks to its agent directly (a WebSocket routed by api)                                                                                                   | Lowest latency, but a second socket per client, against ADR 0014 (one WebSocket to the room)                                                    |

### Drawing text in mixed reality

| Approach                                | Trade-off                                                                                                                                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HTML-in-Canvas** (chosen; ADR to add) | Real HTML and CSS, any character, the web's components. Needs Quest Browser's `html-in-canvas` session feature (WebXR experiments flag). Checked on a Quest 3, Quest Browser 157–158 (spike, 2026-12-04) |
| UIKit (as the hand panel)               | Already used, but its MSDF font has no Japanese glyphs, and a glyph atlas cannot cover arbitrary speech                                                                                                  |
| Canvas 2D sprites (as the captions)     | Any character, but layout, wrapping and interaction are hand-written                                                                                                                                     |

### Moving the panel

`@pmndrs/handle` (chosen), the library IWSDK's grab system uses: `new HandleStore(target).bind(handle)` moves the panel when the bar is grabbed. IWSDK's `DistanceGrabbable` cannot separate the grabbed part from the moved object, so the panel would move when its buttons are pressed.

## Design

### Flow

```
mr-web ── summary-request {requestId} ──▶ Room DO ── agent.summarize({roomId, userId, requestId}) ──▶ UserAgent DO (named by user id)
                                             ▲                                                          │ room.transcript(roomId)
                                             │                                                          │ AI SDK streamText → AI Gateway (model.think)
mr-web ◀── agent-output {requestId, …} ──────┴──────────── room.deliver(userId, output) ◀──────────────┘ batches deltas; writes agent_outputs
```

1. The client sends `summary-request` with a fresh `requestId` on its room socket.
2. The room takes the user id from the socket's attachment, never from the message, and
   calls that user's agent: `agentStub(env, userId).summarize({ roomId, userId, requestId })`.
   It does not wait for the summary.
3. The agent reads the conversation through the room, `RoomRpc.transcript(roomId)`, which
   returns the utterances in order with each speaker's display name. The room owns the log
   (rule 3); the agent does not copy it into its own storage.
4. The agent streams the summary from the language model (AI SDK `streamText`, through AI
   Gateway, model key `model.think`, ADR 0007/0020). It batches deltas and calls
   `RoomRpc.deliver(roomId, userId, output)` with `status: 'streaming'`, then once with
   `'done'` (or `'error'`).
5. The room forwards each `deliver` to the user's open sockets in that room as an
   `agent-output` message, and to no one else. With no socket open, it drops it.
6. When the stream ends, the agent writes one row to `agent_outputs`.

### Protocol (`packages/protocol`)

- Client → room: `{ type: 'summary-request', requestId }`.
- Room → client: `{ type: 'agent-output', requestId, kind: 'summary', status: 'streaming' |
  'done' | 'error', text }`. `text` is the full text so far, not a delta: a lost or
  reordered message then costs nothing, and summaries are short. Bounded length.
- RPC (`./rpc`): `AgentRpc.summarize(request)`, `RoomRpc.transcript(roomId)`,
  `RoomRpc.deliver(roomId, userId, output)`.
- New message types: bump `PROTOCOL_VERSION` (clients reject what they cannot parse).

### Agent (`services/agent`)

- `UserAgent.summarize` starts the work without blocking the caller (`ctx.waitUntil`, or
  the Agents SDK's scheduling) and returns at once.
- Prompt (Japanese output): "what is being discussed now" first, then "how we got here",
  with speakers' names. Short, in Markdown. It uses the most recent part of the log (a
  window in configuration) so long rooms stay cheap and focused.
- Model calls go through one class, so tests use the AI SDK's mock model.
- **How models are reached** (owner's decision, 2026-12-04): AI Gateway's Unified Billing,
  with the existing gateway `moxia`. The agent gets an AI binding (`bindings.ai`, remote in
  development like room's) and calls catalog models through the Agents SDK's AI SDK
  provider: `createAI({ binding: env.AI, id: 'moxia' })` from `agents/models/ai-sdk`, then
  `streamText({ model: ai('openai/…'), … })`. No provider key and no secret: credits on the
  Cloudflare account pay for the model. The gateway must have authentication on (else
  error 2049) and credits loaded. ADR 0009's last update found both in place: a plain
  (non-WebSocket) call through `moxia` was billed to the credits on the Workers Free plan.
  The streaming text call through the binding is the first thing to check when building
  (its WebSocket mode ignores `gateway`; ordinary HTTP streaming should not). The model id is configuration (`model.think`, ADR 0020), in the catalog's
  spelling. ADR 0007 gets an update recording Unified Billing.
- Storage: a new D1 database `moxia-agent`, written only by the agent (ADR 0024). Table
  `agent_outputs`: id (= requestId), user_id, room_id, kind (`summary`), requested_at,
  completed_at, status, text, model. ADR 0015's `agent_memory` will live in the same
  database later.
- One request at a time per user and room, without cancellation (designer's call, to keep
  the protocol and table to `streaming | done | error`): while a summary streams, the
  client's request buttons are disabled, and the room refuses a second request from the
  same user in the same room until the first is `done` or `error` (answering only the asking
  socket with `error`). Closing the panel only
  hides it; the agent finishes and keeps the output. A new request after that reuses the
  one panel and replaces its text.

### Room (`services/room`)

- Handles `summary-request` and implements `transcript` and `deliver`.
- Display names in the transcript come from what the room knows about its participants. A
  speaker the room cannot name is "参加者".

### Client (`apps/mr-web`)

```
src/room/agent-outputs.ts     state: outputs by requestId (no DOM, no IWSDK)
src/html-panel/               HTML drawn into the scene; knows nothing of summaries
  surface.ts                  (built as html-panel.ts) a drawable root on the renderer's
                              canvas + its content element; size following; XR transform
                              each frame
  element-texture.ts          uploads the content element into a three texture on paint
  pointer.ts                  (built as retarget.ts) re-dispatches the browser's trusted
                              events from the root to the deepest element at that point
                              (see "Input" below)
  react.tsx                   renders React into the content element
src/scene/summary-panel.ts    IWSDK system: placement, the bar, close, one panel per user
src/scene/html-feature.ts     (built as session-features.ts, with 'shared') adds
                              'html-in-canvas' to every session; reports whether it was
                              granted
```

- **Texture**: a small uploader of our own, `ElementTexture` (designer's call, revised while
  planning). three's `HTMLTexture` was the first choice: super-three 0.185 (pinned by IWSDK)
  calls the old `texElementImage2D`, and three.js PR #34732 moves it to the current API. But
  even with that change it moves its element to be a direct child of the canvas, and it
  registers for paint only at that moment. The nested structure that XR input needs (below)
  would then need a patch that diverges from upstream, which is a fork to maintain.
  `ElementTexture` does what the spike proved on the headset: a three `Texture` sized to
  the element's snapshot (`getElementImageDefaultSize`, as in PR #34732), filled with
  `texElementSubImage2D` in the canvas's `paint` handler, through `renderer.properties`.
  One `paint` handler on the canvas serves every `ElementTexture` (by `changedElements`).
  Replace it with `HTMLTexture` if three.js ever draws nested drawables.
- **Session feature**: request `html-in-canvas` as an optional feature. If the session does
  not grant it, the summary button is disabled, and the 2D page and the hand panel say that
  summaries need the WebXR experiments flag.
- **Input**: Quest Browser routes XR rays to HTML-in-Canvas content (Meta's design for the
  `html-in-canvas` feature) when the canvas has the old `layoutsubtree` attribute (set next
  to `content="drawable"`) and the canvas's direct child carries a CSS transform from CSS
  pixels to metres in the session's un-offset `local` space. The browser then sends trusted
  pointer and click events with element-local coordinates. Two known gaps, both seen in the
  spike:
  - The transform is also applied when drawing, so the root cannot be drawn: it would
    shrink to nothing. The root holds a nested `drawable` content element, and only that
    is drawn.
  - DOM hit testing stops at the nested drawable, so events arrive at the root.
    `pointer.ts` re-dispatches them to the deepest element under the point, using layout
    boxes (unaffected by the root's transform). It runs inside the trusted event's
    handler, so user activation still applies (focus, keyboard). Once browsers hit-test
    into nested drawables, `pointer.ts` goes away.
  - The XR transform uses the `local` reference space; the scene uses Shared Spaces
    (ADR 0003). `surface.ts` converts the panel's world pose into `local` each frame.
- **Panel**: appears 0.5–0.6 m in front, slightly below eye level, facing the user, when a
  request starts. A bar under it, moved with `@pmndrs/handle` (`HandleStore(panel).bind(bar)`;
  translate only), turns the panel toward the user on release. A close button on the panel.
  The panel is `RayInteractable`, so rays stop at it and do not grab what is behind.
- **Request button**: "Summary" on the hand panel (UIKit; ASCII only, its font has no
  Japanese glyphs), and a 「要約」 button on the room's 2D page (next to 「MRに入る」), for
  desktop, the emulator and end-to-end tests (designer's call).
- **Outside mixed reality** (desktop, before entering): the content element is in the DOM
  and fills as the summary streams. Without a session there is no XR transform, and the
  surface draws the panel in the inline scene like any other object. The grant check
  applies only to immersive sessions.
- **Content**: the summary's text as it streams, line breaks kept, in a fixed-height area
  that scrolls, so the panel does not grow while text arrives. Markdown rendering is the
  follow-up.

## Testing

- Workers (`services/agent`): `summarize` with a mock model and a fake room. It reads the
  transcript, delivers `streaming` then `done`, writes one `agent_outputs` row, and
  delivers `error` (with a row) when the model fails.
- Workers (`services/room`): `summary-request` calls the requester's agent with the id
  from the attachment; `deliver` reaches only that user's sockets; `transcript` returns
  names and order.
- Unit (mr-web): `agent-outputs` state; `pointer.ts` choosing the deepest element from
  given boxes.
- End-to-end (desktop Chromium; two users, outside mixed reality; designer's call): one
  presses 「要約」 on the room page; its panel's content element fills with text and ends
  `done`; the other user's page receives no `agent-output`. The test reads the DOM content
  element, not the drawn panel, so it does not depend on Chromium's HTML-in-Canvas flags or
  on the emulator granting `html-in-canvas`. The model is real through the gateway, or a
  test double behind a development-only switch (builder's call, see below).
- On a headset (by hand, once): the panel streams, can be moved by its bar and closed, and
  its close button works by ray and by pinch.

## Left to the builder

- Batch size and interval for deltas, the transcript window, and the prompt's wording
  (configuration, tuned on real rooms).
- Whether the end-to-end test uses the real model or a development-only double.
- How the room names a speaker who has left (attachments only know who is connected; a
  small name table in the room's storage is one way).
- The exact placement numbers and the bar's look.

## Documents to add

- Spec 0009 (product terms): asking your agent for a summary.
- ADR 0027: text panels are HTML drawn with HTML-in-Canvas. It records the session
  feature, the `layoutsubtree` dependency, the nested-drawable workaround, the own
  `ElementTexture` instead of three's `HTMLTexture`, and when to remove each.
- ADR 0028: what an agent makes is kept in the agent's scope (`moxia-agent`,
  `agent_outputs`). The room is public; sharing copies into the room. Amends
  `docs/architecture.md` rules 3 and 6.
- Spec 0004, open question: when an operator removes a room, the memories and outputs made
  from it are deleted too (D1 first, then the vectors with the same ids).
