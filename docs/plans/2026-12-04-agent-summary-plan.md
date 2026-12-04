# Agent Summary on Request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user asks their own agent for a summary of the room's conversation so far; it
streams into a panel in mixed reality that only they see, kept in the agent's scope.

**Architecture:** The client sends `summary-request` to its room; the room calls the user's
agent; the agent reads the transcript from the room, streams a model's text, and pushes
batches back through `RoomRpc.deliver`, which the room relays to that user's sockets only.
The agent keeps each output in its own D1 database. In the client, a general HTML panel
module (`src/html-panel/`, no IWSDK, no summaries) draws HTML into the scene with
HTML-in-Canvas and routes the browser's XR input into it; a summary system places one such
panel and renders the output into it with React.

**Tech Stack:** TypeScript, Cloudflare Workers / Durable Objects / D1, Agents SDK 0.34.1
(`agents/models/ai-sdk`), AI SDK 7 (`ai`), Zod, IWSDK 1.1 (super-three 0.185),
`@pmndrs/handle` 6.6.32, React 19, Vitest via Vite+, Playwright.

**Spec:** `docs/plans/2026-12-04-agent-summary-design.md` (read it first; this plan does
not repeat its reasons).

## Global Constraints

- Run `pnpm check && pnpm test` before every commit; `pnpm e2e` at the end of Tasks 9 and 10.
- No research context in this repo (AGENTS.md). Product terms only.
- The room holds public content only. Nothing private is written to `moxia-room` or the
  Room DO's storage; the room relays private messages and keeps nothing.
- Only the agent writes `moxia-agent` (ADR 0024). Only the room writes `moxia-room`.
- Model ids are configuration, in the catalog's spelling (`openai/…`), key `model.think`.
- Model calls: `createAI({ binding: env.AI, id: 'moxia' })` from `agents/models/ai-sdk`;
  no provider key, no new secret.
- `src/html-panel/` imports neither `@iwsdk/core` nor anything under `src/room`,
  `src/scene` or `src/speech`. It may import `three` and `react`.
- `src/room/` stays free of DOM and IWSDK (existing rule).
- UIKit text is ASCII only (its font has no Japanese glyphs).
- Imports are extensionless; workspace packages export source.

## Review Focus

1. **Two tabs or devices of one user in one room**: the output reaches every socket of that
   user in the room and no one else's. Test in Task 3 (`deliver` with two sockets of `u1`
   and one of `u2`).
2. **The requester leaves mid-stream**: `deliver` finds no socket and drops the output; the
   agent still finishes and writes its row; the room's in-flight mark is cleared, so a new
   request after rejoining works. Tests in Tasks 3 and 4.
3. **An empty room log**: the agent does not call the model; it delivers `done` with a fixed
   short text (`まだ会話がありません。`) and writes the row. Test in Task 4.
4. **The model fails mid-stream**: the client gets `error` with the text so far kept, the
   row has `status = 'error'`, and the button is enabled again. Tests in Tasks 4 and 6.
5. **The panel's size changes while text streams** (fonts loading, text growing past the
   fixed height): the texture is re-allocated at the new snapshot size and the plane's
   aspect follows; hit coordinates stay correct. Test in Task 7 (`ElementTexture` resize)
   and Task 8 (`HtmlPanel.size`).

---

### Task 1: Documents

**Files:**

- Create: `docs/specs/0009-agent-summary.md` (from `docs/specs/_template.md`)
- Create: `docs/adr/0027-html-panels-with-html-in-canvas.md`
- Create: `docs/adr/0028-agent-outputs-in-the-agents-scope.md`
- Modify: `docs/adr/0007-ai-sdk-and-cloudflare-ai-gateway.md` (append "Update 2026-12-05")
- Modify: `docs/architecture.md` (rules 3 and 6; data-flow diagram adds `agent_outputs`)
- Modify: `docs/specs/0004-agent-memory.md` (open question on removed rooms)

- [ ] **Step 1: Spec 0009.** Goal, behavior and acceptance criteria in product terms, from
      the design's Goals, "Request button", "Panel" and "Outside mixed reality". Acceptance
      criteria include: the button is disabled while a summary streams and when the session
      lacks `html-in-canvas`; the panel shows the first text within 3 s of pressing (headset,
      normal room); only the requester sees it; it can be moved by its bar and closed; the
      output is kept with its room and times. Status: Draft.
- [ ] **Step 2: ADR 0027.** Decision as in the design's "Drawing text in mixed reality",
      "Texture" and "Input". Record: Quest Browser 157–158 results from the spike (2026-12-04),
      the `html-in-canvas` session feature and the WebXR experiments flag, the old
      `layoutsubtree` attribute that XR routing needs, the nested drawable and why, the
      re-dispatch, `ElementTexture` instead of `HTMLTexture` and why. A "Revisit when" list:
      browsers hit-test into nested drawables (remove re-dispatch); routing reads
      `content="drawable"` (drop `layoutsubtree`); three's `HTMLTexture` handles nested
      drawables (replace `ElementTexture`).
- [ ] **Step 3: ADR 0028.** Decision as in the design's "Where things live" and the
      `agent_outputs` table; delivery approach A from "Approaches".
- [ ] **Step 4: ADR 0007 update, architecture rules, spec 0004 note.** ADR 0007: catalog
      models through the AI binding with Unified Billing on gateway `moxia`. Architecture rule
      3 adds "The room's state and log are public; what an agent makes for its user is kept by
      the agent (ADR 0028)"; rule 6 adds "The room relays private messages and keeps none of
      them". Spec 0004: open question "When an operator removes a room, memories and outputs
      made from it are deleted (D1 first, then vectors with the same ids)".
- [ ] **Step 5: Check and commit.** Run `pnpm check`. Commit `docs: spec 0009, ADR 0027–0028
  for the agent summary`.

### Task 2: Protocol

**Files:**

- Modify: `packages/protocol/src/messages.ts`, `packages/protocol/src/messages.test.ts`
- Modify: `packages/protocol/src/rpc.ts`

**Interfaces:**

- Produces (wire):
  - `MAX_AGENT_OUTPUT_LENGTH = 8000`
  - client `{ type: 'summary-request', requestId: string /* uuid */ }`
  - server `{ type: 'agent-output', requestId: string, kind: 'summary', status:
    'streaming' | 'done' | 'error', text: string /* ≤ MAX_AGENT_OUTPUT_LENGTH */ }`
  - `type AgentOutputMessage = Extract<ServerMessage, { type: 'agent-output' }>`
  - `type AgentOutput = Omit<AgentOutputMessage, 'type'>`
  - `PROTOCOL_VERSION = 4`
- Produces (rpc.ts):
  - `type TranscriptLine = { speaker: string; startedAt: number; text: string }`
  - `type SummaryRequest = { roomId: string; userId: string; requestId: string }`
  - `RoomRpc.transcript(roomId: string, limit: number): Promise<TranscriptLine[]>` — the
    latest `limit` utterances, oldest first.
  - `RoomRpc.deliver(roomId: string, userId: string, output: AgentOutput): Promise<void>`
  - `AgentRpc.summarize(request: SummaryRequest): Promise<void>` — returns once the work
    has started.

- [ ] **Step 1: Failing tests** in `messages.test.ts`: `summary-request` with a uuid parses;
      without `requestId` or with a non-uuid it is null; `agent-output` with each status parses;
      `text` of 8001 characters is null; `kind: 'image'` is null; a `hello` with protocol 3 is
      null.
- [ ] **Step 2: Run** `pnpm --filter @moxia/protocol test` — expected FAIL.
- [ ] **Step 3: Implement** the schemas, types, constants and the version bump; add the RPC
      types to `rpc.ts`.
- [ ] **Step 4: Run** the protocol tests — PASS. `pnpm check` will now fail in room and agent
      (unimplemented RPC methods); add stubs that throw `new Error('not implemented')` in
      `Room` and `UserAgent` so the workspace type-checks.
- [ ] **Step 5: Commit** `feat(protocol): summary requests and agent outputs`.

### Task 3: Room — names, transcript, request, relay

**Files:**

- Create: `services/room/src/speakers.ts`, `services/room/src/speakers.test.ts`
- Modify: `services/room/src/room-log.ts` (add `latest`), `services/room/src/room-log.test.ts`
- Modify: `services/room/src/room.ts`, `services/room/src/room.test.ts`
- Create: `services/room/test/fake-agent.ts`

**Interfaces:**

- Consumes: Task 2's types.
- Produces:
  - `class Speakers { constructor(storage: DurableObjectStorage); remember(userId: string,
    name: string): Promise<void>; nameOf(userId: string): Promise<string | null> }` — names
    kept in the Room DO's storage under `speaker:<userId>`. (Display names are public in the
    room, so this does not break the public-only rule.)
  - `RoomLog.latest(roomId: string, limit: number): Promise<UtteranceRow[]>` — oldest first.
  - `Room.agents: (userId: string) => AgentRpc` — defaults to `agentStub(this.env, userId)`;
    tests replace it, as they replace `transcriber`.

- [ ] **Step 1: Failing tests.**
  - `speakers.test.ts`: `remember('u1','上原')` then `nameOf('u1')` is `'上原'`; unknown is
    `null`; a second `remember` replaces the name.
  - `room-log.test.ts`: `latest(room, 2)` of three utterances returns the last two, oldest
    first.
  - `room.test.ts` (with `FakeAgent` recording calls): hello stores the speaker's name;
    `transcript(room, 50)` maps utterances to `{ speaker, startedAt, text }` with `'参加者'`
    for an unknown user; a `summary-request` from `u1` calls `agents('u1').summarize` with
    the room id from the attachment and the message's `requestId`; a second request from
    `u1` before `done` is ignored; after `deliver(…, { status: 'done' })` a new request goes
    through; `deliver` to `u1` reaches both of `u1`'s sockets and not `u2`'s; `deliver` with
    no socket of that user resolves without error; a failing `summarize` call sends that
    user `agent-output` with `status: 'error'` and clears the in-flight mark.
- [ ] **Step 2: Run** `pnpm --filter @moxia/room test` — FAIL.
- [ ] **Step 3: Implement.** In `Room`: `speakers.remember` in `hello`; a `summary-request`
      case in `handle` that checks an in-memory `Set<string>` of in-flight `userId`s, adds it,
      and calls `this.agents(userId).summarize(...)` without awaiting the summary (catch → error
      output to that user, clear mark); `transcript` and `deliver` RPCs (`deliver` clears the
      mark on `done`/`error`, then sends `agent-output` to the joined sockets whose attachment
      `userId` matches). The in-flight set is in memory only: after an eviction a request is
      allowed again, which is harmless.
- [ ] **Step 4: Run** the room tests — PASS.
- [ ] **Step 5: Commit** `feat(room): relay summary requests and agent outputs`.

### Task 4: Agent — storage, model, summarize

**Files:**

- Create: `services/agent/database.ts` (like `services/room/database.ts`: `AGENT_DATABASE`
  with `name: 'moxia-agent'`, `localId: '00000000-0000-4000-8000-00000000a6e7'`,
  `productionId` filled in Task 11)
- Create: `services/agent/migrations/0001_agent_outputs.sql`
- Modify: `services/agent/cloudflare.config.ts` (`DB: bindings.d1(...)`,
  `AI: bindings.ai({ dev: { remote: true } })`), `services/agent/package.json` (deps `ai@^7`,
  `@ai-sdk/provider@^4`; scripts `db:migrate:local` / `db:migrate:remote` as room's, local
  state `--persist-to ../api/.cloudflare/state`), `services/agent/vitest.config.ts`
  (`remoteBindings: false`, `TEST_MIGRATIONS`, setup file)
- Create: `services/agent/test/apply-migrations.ts`, `services/agent/test/fake-room.ts`
- Create: `services/agent/src/output-store.ts` (+ test)
- Create: `services/agent/src/summary-prompt.ts` (+ test)
- Create: `services/agent/src/delta-batcher.ts` (+ test)
- Create: `services/agent/src/models.ts`
- Modify: `services/agent/src/user-agent.ts`, `services/agent/src/user-agent.test.ts`,
  `services/agent/src/stubs.ts` (`roomStub` unchanged)
- Modify: `AGENTS.md` (agent's migrations commands, next to room's)

**Interfaces:**

- Table `agent_outputs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, room_id TEXT NOT NULL,
  kind TEXT NOT NULL, status TEXT NOT NULL, text TEXT NOT NULL, model TEXT NOT NULL,
  requested_at INTEGER NOT NULL, completed_at INTEGER NOT NULL)`, index
  `(user_id, room_id, requested_at)`. One row per finished request (`done` or `error`).
- `class OutputStore { constructor(db: D1Database); write(row: OutputRow): Promise<void> }`,
  `type OutputRow` mirrors the columns in camelCase.
- `const SUMMARY = { transcriptLimit: 200, batchMs: 150 } as const` and
  `const MODELS = { think: 'openai/gpt-6.2-sol' } as const` in `models.ts`, with
  `thinkingModel(env: Env): LanguageModel` (`createAI({ binding: env.AI, id: 'moxia' })(MODELS.think)`).
- `summaryPrompt(lines: TranscriptLine[]): { system: string; prompt: string }` — Japanese
  output, Markdown, two parts: 「いまの話題」 first, then 「ここまでの流れ」 with speakers'
  names; at most about 200 Japanese characters per part. Pure.
- `class DeltaBatcher { constructor(send: (text: string) => Promise<void>, ms: number,
  timers?: Timers); push(full: string): void; flush(): Promise<void> }` — sends the latest
  full text at most once per `ms`, never two sends in flight, and `flush` sends what is
  pending. (`Timers` as in room's `speech-stream.ts`; copy the type, it is tiny.)
- `UserAgent`: `rooms: (roomId: string) => RoomRpc` (default `roomStub(this.env, roomId)`),
  `model: () => LanguageModel` (default `thinkingModel(this.env)`); tests replace both.
  `summarize(request)` schedules the work with `this.ctx.waitUntil(...)` and returns.

- [ ] **Step 1: First check the model route by hand** (design: "the first thing to check").
      With `pnpm dev` running and a throwaway route or script, call `streamText` with
      `thinkingModel` and a one-line prompt; confirm text streams and the call shows in the
      gateway `moxia`'s logs. Confirm the catalog spelling of the model id. Write what you
      found into ADR 0007's update (Task 1 file). Do not commit the throwaway code.
- [ ] **Step 2: Failing tests.**
  - `output-store.test.ts`: `write` then `SELECT` returns the row.
  - `summary-prompt.test.ts`: the prompt lists lines as `話者: 本文` in order; the system
    text asks for 「いまの話題」 and 「ここまでの流れ」 and Markdown.
  - `delta-batcher.test.ts` (fake timers): pushes `'a'`,`'ab'`,`'abc'` within 150 ms send
    `'a'` then, after 150 ms, `'abc'` only; `flush` sends a pending text; a slow send
    defers the next.
  - `user-agent.test.ts` (with `FakeRoom` and the AI SDK's mock language model from
    `ai/test`, streaming chunks `いまの`,`話題`): `summarize` resolves before the stream ends;
    eventually `FakeRoom` has received `streaming` deliveries ending with `done` and text
    `いまの話題`; one `agent_outputs` row with `status 'done'`; with an empty transcript the
    model is not called and `done` carries `まだ会話がありません。`; a model that throws after
    one chunk gives a final `error` delivery with the text so far and a row with `status
    'error'`.
- [ ] **Step 3: Run** `pnpm --filter @moxia/agent test` — FAIL.
- [ ] **Step 4: Implement** the files above. `summarize`: read `transcript(roomId,
  SUMMARY.transcriptLimit)`, short-circuit on empty, `streamText` with `summaryPrompt`, push
      each accumulated text into the batcher (each send is `rooms(roomId).deliver(roomId,
  userId, { requestId, kind: 'summary', status: 'streaming', text })`, text cut to
      `MAX_AGENT_OUTPUT_LENGTH`), then `flush`, deliver `done`, write the row. Any error after
      start: deliver `error` with the text so far, write the row with `status 'error'`. Never
      throws out of the scheduled work (log with `console.error`).
- [ ] **Step 5: Run** the agent tests — PASS. Run `pnpm --filter @moxia/agent
  db:migrate:local`, then `pnpm check && pnpm test`.
- [ ] **Step 6: Commit** `feat(agent): summarize the room for its user and keep the output`.

### Task 5: Session features

**Files:**

- Rename: `apps/mr-web/src/scene/shared-feature.ts` → `session-features.ts` (and its test)
- Modify: `apps/mr-web/src/scene/start-scene.ts`

**Interfaces:**

- `requestSessionFeatures(xr: XrEntry, features: readonly string[]): void` — the existing
  wrapper generalised; adds each feature to `optionalFeatures` once.
- `SESSION_FEATURES = ['shared', 'html-in-canvas'] as const`
- `granted(session: XRSession | undefined, feature: string): boolean` —
  `session?.enabledFeatures?.includes(feature) ?? false`.

- [ ] **Step 1: Failing tests** (move the existing ones, then add): both features are added
      to `requestSession` and `offerSession`; an init that already lists one keeps a single
      copy; `granted` is false without a session, without `enabledFeatures`, and true when
      listed.
- [ ] **Step 2: Run** `pnpm --filter @moxia/mr-web test` — FAIL.
- [ ] **Step 3: Implement**; `start-scene.ts` calls `requestSessionFeatures(navigator.xr,
  SESSION_FEATURES)`.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `refactor(mr-web): request session features
  in one place; add html-in-canvas`.

### Task 6: Client state — agent outputs

**Files:**

- Create: `apps/mr-web/src/room/agent-outputs.ts`, `agent-outputs.test.ts`
- Modify: `apps/mr-web/src/room/room-connection.ts` (+ test), `room-link.ts` (+ test)

**Interfaces:**

- `RoomConnection.onAgentOutput(listener: (msg: AgentOutputMessage) => void): () => void`
- `class AgentOutputs { apply(msg: AgentOutputMessage): void; get latest(): AgentOutput |
  null; get busy(): boolean; begin(requestId: string): void }` — keeps the latest request
  only; `busy` is true from `begin` until that request's `done`/`error`; outputs for other
  request ids are ignored.
- `RoomLink.outputs: AgentOutputs`; `RoomLink.requestSummary(): boolean` — false (and sends
  nothing) when busy or not joined; otherwise `begin(crypto.randomUUID())`, sends
  `summary-request`, notifies listeners, returns true.

- [ ] **Step 1: Failing tests**: `apply` of `streaming` then `done` leaves `latest.text` and
      `busy` false; an output with another request id is ignored; `error` keeps the text and
      clears `busy`; `requestSummary` twice sends one message; before `setHello` it sends none;
      `RoomConnection` routes an `agent-output` message to its listener.
- [ ] **Step 2–4: Run (FAIL), implement, run (PASS).**
- [ ] **Step 5: Commit** `feat(mr-web): agent outputs in the room link`.

### Task 7: HTML panel — canvas host and element texture

**Files:**

- Create: `apps/mr-web/src/html-panel/canvas-host.ts`, `element-texture.ts`, `index.ts`,
  and tests `canvas-host.test.ts`, `element-texture.test.ts`
- Create: `apps/mr-web/src/html-panel/AGENTS.md` (what the module is, the browser facts from
  ADR 0027, the import rule from Global Constraints)

**Interfaces:**

- `class HtmlCanvasHost` — one per renderer canvas:
  - `static for(canvas: HTMLCanvasElement): HtmlCanvasHost` (one instance per canvas)
  - `readonly supported: boolean` — `'requestPaint' in canvas &&
    'texElementSubImage2D' in WebGL2RenderingContext.prototype`
  - `constructor` sets `content="drawable"` and `layoutsubtree` on the canvas and installs
    the only `onpaint` handler, which calls `paint()` on each registered texture whose
    element is in `event.changedElements`.
  - `adopt(root: HTMLElement): void` — appends `root` as a direct child of the canvas.
  - `register(texture: ElementTexture): () => void`; `requestPaint(): void`.
- `class ElementTexture extends Texture` (three):
  - `constructor(host: HtmlCanvasHost, element: HTMLElement, renderer: WebGLRenderer)`
  - `paint(): void` — reads the snapshot size (`canvas.getElementImageDefaultSize(element)`,
    ceil; falls back to `offsetWidth/Height × devicePixelRatio` when absent), (re)allocates
    the GL storage when the size changed, uploads with `texElementSubImage2D(TEXTURE_2D, 0,
    0, 0, element, { width, height })`, restores three's GL state
    (`renderer.resetState()`), and emits `'resize'` (three `EventDispatcher`) with
    `{ width, height }` when the size changed.
  - `readonly size: { width: number; height: number }` (device pixels).
  - `generateMipmaps = false`, linear filters, `colorSpace = SRGBColorSpace`, `flipY` as
    the spike (`UNPACK_FLIP_Y_WEBGL` true).
- `index.ts` exports the public names of Tasks 7–8 only.

- [ ] **Step 1: Failing tests** (happy-dom with a fake GL context and a fake
      `getElementImageDefaultSize`): the host sets both attributes once, adopts roots as direct
      children, and calls `paint` only for changed elements; `ElementTexture.paint` allocates
      on first paint and on a size change but not otherwise, uploads every paint with the
      current size, and emits `resize` only on change; `supported` is false without
      `requestPaint`.
- [ ] **Step 2–4: Run (FAIL), implement, run (PASS).**
- [ ] **Step 5: Commit** `feat(mr-web): html panels — canvas host and element texture`.

### Task 8: HTML panel — panel, XR placement, input, React

**Files:**

- Create: `apps/mr-web/src/html-panel/html-panel.ts`, `retarget.ts`, `local-space.ts`,
  `react.tsx`, and tests `html-panel.test.ts`, `retarget.test.ts`, `local-space.test.ts`

**Interfaces:**

- Consumes: Task 7.
- `class HtmlPanel` — one panel, no IWSDK:
  - `constructor(host: HtmlCanvasHost, renderer: WebGLRenderer, options: { widthM: number;
    className?: string })`
  - `readonly root: HTMLElement` (direct child of the canvas; carries the XR transform and
    receives the browser's input), `readonly content: HTMLElement` (nested `drawable`,
    drawn, marked `data-html-panel-content`), `readonly object: Mesh` (a plane `widthM` wide, height from the texture's
    aspect, `MeshBasicMaterial` with the `ElementTexture`, transparent, front side).
  - `syncXr(localFromWorld: Matrix4 | null): void` — `null` clears the root's transform
    (outside XR); otherwise sets `root.style.transform = matrix3d(localFromWorld ×
    object.matrixWorld × pxToPlane)` with `transform-origin: 0 0`, where `pxToPlane` maps
    CSS px (x right, y down, origin top-left of `content`) to the plane's local metres.
    Skips the DOM write when the string is unchanged.
  - `setInteractive(on: boolean): void` — `pointer-events` on `root`.
  - `dispose(): void` — removes elements, unregisters, disposes texture, geometry, material.
- `retarget.ts`:
  - `type Box = { element: Element; x: number; y: number; width: number; height: number;
    children: Box[] }`
  - `deepestAt(box: Box, x: number, y: number): Element | null` — pure; last child wins on
    overlap (painting order).
  - `layoutBoxes(content: HTMLElement): Box` — from `offsetLeft/Top/Width/Height`, relative
    to `content` (layout boxes ignore the root's transform).
  - `class Retargeter { constructor(root: HTMLElement, content: HTMLElement); dispose():
    void }` — for trusted `pointerdown`, `pointerup`, `pointermove`, `click` whose target is
    `root`, finds `deepestAt(layoutBoxes(content), e.clientX, e.clientY)` and dispatches a
    copy (`PointerEvent`/`MouseEvent`, `bubbles: true`, same coordinates and pointer data)
    to it; for `click`, calls `target.click()` instead so default actions run. Events whose
    target is already inside `content` are left alone (a browser that hit-tests nested
    drawables needs nothing). Quest Browser 158 reports the root-local point as
    `clientX/clientY` (spike); a test pins this assumption in one place.
- `local-space.ts`: `class LocalSpace { constructor(xr: WebXRManager); update(frame:
  XRFrame | undefined): Matrix4 | null }` — requests a `'local'` reference space on session
  start, and each frame returns `local ← world` from `frame.getPose(worldSpace,
  localSpace)` (`worldSpace = xr.getReferenceSpace()`), or `null` outside a session or
  before the space resolves.
- `react.tsx`: `renderInto(panel: HtmlPanel, node: ReactNode): { update(node: ReactNode):
  void; unmount(): void }` — a React root on `panel.content`.

- [ ] **Step 1: Failing tests.**
  - `retarget.test.ts`: `deepestAt` returns the button inside a paragraph at a point in the
    button, the paragraph outside it, `null` outside the root box, and the later sibling on
    overlap; `Retargeter` forwards a trusted-looking `click` on `root` at the button's point
    as `button.click()` and ignores a click whose target is inside `content`.
  - `html-panel.test.ts`: the plane's height follows the texture's `resize`; `syncXr(null)`
    clears the transform; `syncXr(identity)` with a 0.4 m panel of 640 CSS px puts
    `matrix3d` with scale `0.000625` and the top-left corner at `(-0.2, h/2, 0)`; `dispose`
    removes `root` from the canvas.
  - `local-space.test.ts`: `null` without a session; the inverse of the given pose with a
    fake frame.
- [ ] **Step 2–4: Run (FAIL), implement, run (PASS).**
- [ ] **Step 5: Commit** `feat(mr-web): html panels — placement in XR, input, React`.

### Task 9: Summary panel and buttons

**Files:**

- Create: `apps/mr-web/src/scene/html-panels.ts` (IWSDK system), `summary-panel.ts`
  (IWSDK system), `summary-view.tsx` (React content), `summary-view.test.tsx`,
  `summary-placement.ts` (+ test)
- Modify: `apps/mr-web/src/scene/start-scene.ts`, `room-globals.ts`,
  `status-panel.ts`, `apps/mr-web/public/ui/status.uikitml`,
  `apps/mr-web/src/pages/scene-page.tsx` (+ test), `apps/mr-web/src/room/room-status.ts`
  (+ test), `apps/mr-web/package.json` (`@pmndrs/handle` `6.6.32`, the version IWSDK uses)

**Interfaces:**

- Consumes: Tasks 5, 6, 8.
- `HtmlPanelSystem` (`html-panels.ts`): owns the `HtmlCanvasHost` for
  `world.renderer.domElement` and one `LocalSpace`; `htmlPanelsOf(world): { host:
  HtmlCanvasHost; create(options): HtmlPanel; supportedInSession(): boolean }` via
  `world.globals`; each frame calls `syncXr` on every live panel. `supportedInSession()` is
  `host.supported && (no session || granted(session, 'html-in-canvas'))`.
- `summaryPlacement(head: Pose): Pose` — pure: 0.55 m ahead on the horizontal, 0.15 m below
  eye height, facing the head (yaw only).
- `SummaryView({ output, onClose }: { output: AgentOutput | null; onClose(): void })` —
  heading 「要約」, the text with `white-space: pre-wrap` in a fixed-height (about 360 CSS
  px), scrollable area; status line 「まとめています…」 while `streaming`,
  「要約できませんでした」 on `error`; a 「閉じる」 button. Tailwind classes from `@moxia/ui`'s
  theme.
- `SummaryPanelSystem`: one `HtmlPanel` (`widthM: 0.4`) and a bar mesh (0.12 × 0.012 m,
  0.03 m under the panel) under one `Group` entity (`createTransformEntity`, persistent,
  `RayInteractable`). On a new request: show at `summaryPlacement(head)`. On close: hide
  (the output stays in `RoomLink.outputs`). Dragging: `new HandleStore(group, () => ({
  rotate: false, scale: false, translate: true, multitouch: false }))` bound to the bar
  mesh; on release, turn the group to face the head (yaw only). The panel is interactive
  (`setInteractive`) only while shown.
- Hand panel: a UIKit `Button id="summary-request"` labelled `Summary`; disabled
  (`pointerEvents: 'none'`, dimmed) while `outputs.busy` or `!supportedInSession()`; a text
  line `SUMMARY NEEDS WEBXR FLAG` when not supported in the session.
- Scene page: a 「要約」 `Button` next to 「MRに入る」, disabled while busy; outside a session
  it shows the latest output in the inline scene's panel as well (the content element is in
  the DOM, which Task 10's test reads). When the session lacks `html-in-canvas`, the page
  shows 「要約には Quest Browser の WebXR experiments フラグが必要です」.
- `room-status.ts`: the status `<pre>` adds `summary: <status>` for the latest output
  (`none` when there is none), for tests and desktop.

- [ ] **Step 1: Failing tests**: `summaryPlacement` (ahead, below, facing); `SummaryView`
      shows the streaming line, the text, the error line, and calls `onClose`; the scene page's
      「要約」 is disabled while busy and calls `requestSummary`; `room-status` reports
      `summary: streaming`/`done`.
- [ ] **Step 2–4: Run (FAIL), implement, run (PASS).**
- [ ] **Step 5: Emulator check** (iwsdk CLI, managed browser in a room, as in AGENTS.md):
      enter XR, press `Summary` on the hand panel by ray (palm toward the head, as for the
      microphone button), see the panel appear in front, drag the bar, press 「閉じる」 by ray.
      Screenshots to the PR.
- [ ] **Step 6: Commit** `feat(mr-web): summary panel and buttons`.

### Task 10: End-to-end test

**Files:**

- Create: `e2e/tests/summary.spec.ts`

- [ ] **Step 1: Write** the test (two signed-in users in one room, outside mixed reality):
      A speaks nothing; the room log is seeded by the speech fixture as in `speech.spec.ts`
      (A's microphone in XR), then both exit XR; A presses 「要約」; A's status reads
      `summary: done` within 60 s and A's panel content element (`[data-html-panel-content]`,
      set by `HtmlPanel`) contains text; B's status reads `summary: none` throughout. Runs on
      both targets (the real model through the gateway; each run costs one short summary).
- [ ] **Step 2: Run** `pnpm e2e` with `pnpm dev` up — PASS. **Step 3: Commit**
      `test(e2e): one user's summary reaches only that user`.

### Task 11: Production

- [ ] **Step 1: Create the database** — operator command, confirm with the owner first:
      `pnpm --filter @moxia/agent exec cf d1 create moxia-agent`; put its id in
      `services/agent/database.ts` `productionId`; commit.
- [ ] **Step 2: Migrate** `pnpm --filter @moxia/agent db:migrate:remote` before merging.
- [ ] **Step 3: Merge** (Workers Builds deploys room and agent), then `pnpm e2e:prod` —
      PASS.
- [ ] **Step 4: Headset check** (owner, once): spec 0009's acceptance criteria on a Quest 3,
      including the first text within 3 s and pinching 「閉じる」. Tick the spec's boxes; Status
      Accepted.
