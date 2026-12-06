# Images from your agent, shared into the room: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Draw button makes the user's agent draw the idea being discussed; pictures go to the user's lasting gallery; Share puts one into the room as a panel everyone can move and delete.

**Architecture:** The Agent DO starts one `ImageWorkflow` (Agents SDK `AgentWorkflow`) per drawing. The Workflow writes the prompt, generates the picture, stores it once at `images/<imageId>` in R2, and reports back. The agent keeps the gallery references in `moxia-agent`. The room keeps panels in DO storage and logs shares in `moxia-room`, by reference: no copies. api serves pictures and the gallery list. The client shows the gallery on a fourth window page and shared pictures as generic panels (a UIKit frame around HTML-in-Canvas content).

**Tech Stack:** Cloudflare Workers, Durable Objects, Workflows, R2, D1; Agents SDK 0.34 (`agents/workflows`); AI SDK 7 (`generateText`, `generateImage`); Hono; Zod; IWSDK + UIKit + HTML-in-Canvas; Vitest with `@cloudflare/vitest-plugin`; Playwright.

**Spec:** `docs/plans/2026-12-06-image-generation-design.md` (approved). Task 1 turns it into `docs/specs/0011-agent-images.md`.

## Global Constraints

- Up to 10 drawings in progress per user. The 11th is refused with reason `busy`.
- Picture files live at `images/<imageId>` in one R2 bucket. They are written once, by `ImageWorkflow` only, and never changed. Nothing is ever copied per share.
- Only the owner may read a picture until it has been shared into a room; after that, any signed-in user may. The prompt is returned to its owner only.
- An agent's picture reaches anyone else only through the owner's `image-share` (architecture rule 7). No auto mode.
- Any participant may move or delete any panel. The client sends `item-delete` only after a confirmation.
- Panels live in Room DO storage for the room session; the room clears them when the room empties. Log rows and files stay.
- The model ids are configuration: `MODELS.image = 'openai/gpt-image-2.6-flare'` and the existing `MODELS.think`, both through the AI Gateway `moxia` (ADR 0007, 0020).
- UIKit strings are English and live in one module (`apps/mr-web/src/scene/ui-strings.ts`). HTML strings are Japanese: 「描いています…」, 「描けませんでした」, 「まだ会話がありません。」, 「同時に描けるのは10枚までです」, 「<name>さんが共有」.
- Panel placement rule (design, Client): with 2+ people, place the panel in the bisector of the widest angular gap around the heads' floor-plane centre, 0.6 m outside the farthest head, at the mean head height + 0.05 m, facing the centre. Alone: 1 m in front of the sharer at eye height. With no head (2D page): the cube's start, `[0, 1, -1]`. Each later panel steps 0.1 m beyond the panel's width along the tangent until it overlaps none. With two people the gaps are equal: take the gap on the sharer's right.
- Each store has one writer (ADR 0024); api only reads.
- `pnpm check && pnpm test` pass after every task.
- Nothing about research goes into this repo (public).

## Review Focus

1. **A picture id that is not the sender's** in `image-share` (someone else's, unfinished, failed, or unknown): the room must refuse it and share nothing. → Task 6 test `refuses to share a picture the user does not own or that is not done`.
2. **A Workflow that dies without reporting** (eviction, a deploy, a step out of retries): the gallery slot must not stay 「描いています…」 forever or hold one of the 10 places. → Task 4 test `an in-progress drawing older than IMAGE_IN_PROGRESS_MS no longer counts and lists as error`.
3. **Two people deleting, or one moving while another deletes, the same panel:** the panel is removed once, and a later `move` / `release` for it is ignored. → Task 6 test `delete wins over a held panel; later moves are ignored`.
4. **A picture fetched by a user who is neither owner nor in a room it was shared to,** including an id that does not exist: 404, the same for both, so ids cannot be probed. → Task 7 tests.
5. **The owner leaves the room before the drawing finishes:** the result is still recorded, appears in the gallery on next load, and `deliver` to an empty room is harmless. → Task 4 test `a drawing finished after its user left is recorded and delivery failures are ignored`.

---

## File structure

| File                                              | Responsibility                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `docs/specs/0011-agent-images.md`                 | the feature spec (new)                                                        |
| `packages/protocol/src/messages.ts`               | wire messages: image request/share, item content, item-removed, image outputs |
| `packages/protocol/src/images.ts`                 | gallery list wire types for api (`GalleryImage`, `GalleryPage`), limits       |
| `packages/protocol/src/rpc.ts`                    | `AgentRpc.drawImage`, `AgentRpc.imageForShare`                                |
| `services/agent/migrations/0002_agent_images.sql` | `agent_images` table                                                          |
| `services/agent/src/image-store.ts`               | `ImageStore`: gallery references in D1                                        |
| `services/agent/src/image-workflow.ts`            | `ImageWorkflow`: prompt → generate → store → report                           |
| `services/agent/src/image-prompt.ts`              | the prompt-writing prompt                                                     |
| `services/agent/src/user-agent.ts`                | `drawImage`, workflow callbacks, `imageForShare`                              |
| `services/room/migrations/0003_shared_items.sql`  | share/delete log                                                              |
| `services/room/src/shared-panels.ts`              | `SharedPanels`: panels in DO storage                                          |
| `services/room/src/share-log.ts`                  | `ShareLog`: rows in `shared_items`                                            |
| `services/room/src/room.ts`                       | routes the new messages                                                       |
| `services/api/src/images.ts`                      | `/images/:id` and `/me/images`                                                |
| `apps/mr-web/src/room/gallery.ts`                 | `Gallery`: the user's pictures and drawings in progress (no DOM)              |
| `apps/mr-web/src/room/panels.ts`                  | `Panels`: shared panels' state (no DOM)                                       |
| `apps/mr-web/src/room/panel-placement.ts`         | `placePanel()`: the placement rule (pure)                                     |
| `apps/mr-web/src/room/images-api.ts`              | fetches the gallery and picture bytes from api                                |
| `apps/mr-web/src/scene/ui-strings.ts`             | every UIKit string                                                            |
| `apps/mr-web/src/scene/panel.ts`                  | the generic panel (UIKit frame + HTML content)                                |
| `apps/mr-web/src/scene/images-page.tsx`           | the window's Images page HTML                                                 |
| `e2e/tests/images.spec.ts`                        | end to end                                                                    |

---

### Task 1: The spec and the documents it changes

**Files:**

- Create: `docs/specs/0011-agent-images.md` (from `docs/specs/_template.md`)
- Modify: `docs/adr/0028-*.md`, `docs/architecture.md`, `docs/specs/0010-moxia-window.md`

- [ ] **Step 1:** Write spec 0011. Status Draft. Its Behavior follows design Goals 1–11. Its Acceptance criteria are one checkbox per Goal plus the five Review Focus lines. Its Out of scope is the design's Non-goals. Use product words only.
- [ ] **Step 2:** ADR 0028: add an "Amended 2026-12-06" section. It says: kind `image`; pictures are files in R2 at `images/<imageId>`, shared by reference (this replaces "sharing is pasting"); gallery references live in `agent_images`; unreferenced files are removed later by a background job.
- [ ] **Step 3:** `docs/architecture.md`: in the data flow, R2 holds `images/` written by the Workflow and read by api; the room holds panels. Rule 3 says files are owned through references. spec 0010: add the fourth menu page, Images (Behavior 3).
- [ ] **Step 4:** Run `pnpm check`. Expected: pass (formatting). Commit `docs: spec 0011, agent images; ADR 0028 amended`.

### Task 2: Bindings, tables, and the image model path

**Files:**

- Modify: `services/agent/cloudflare.config.ts`, `services/api/cloudflare.config.ts`, `services/agent/src/models.ts`, `services/agent/src/index.ts`
- Create: `services/agent/migrations/0002_agent_images.sql`, `services/agent/src/image-workflow.ts` (skeleton), `services/images.ts` at the repo's config level or beside `database.ts` (`IMAGES_BUCKET = { name: 'moxia-images' }`)

**Interfaces:**

- Produces: `env.IMAGES: R2Bucket` (agent: read/write; api: read), `env.IMAGE_WORKFLOW: Workflow` (agent), `env.AGENT_DB: D1Database` (api, read), `MODELS.image`, `imageModel(env): ImageModel`.

- [ ] **Step 1:** Find the `cf/config` binding helpers for R2 and Workflows. Load the `cloudflare:cf-cli` skill and read `cf/config`'s types. Do not guess them. Add `IMAGES` and `IMAGE_WORKFLOW` (class `ImageWorkflow`, exported from `src/index.ts`) to agent, and `IMAGES` and `AGENT_DB` to api. Run `pnpm types`.
- [ ] **Step 2:** Write the migration:

```sql
-- The user's gallery (spec 0011, ADR 0028): one row per drawing. Written only by the
-- UserAgent DO. `id` is the image id (server-made UUID, also the R2 key images/<id>);
-- `request_id` is the client's. status: 'pending' | 'done' | 'error'. reason (on error):
-- 'no-conversation' | 'failed'. prompt is shown to the owner only.
CREATE TABLE agent_images (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  prompt TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX agent_images_user_requested ON agent_images (user_id, requested_at DESC);
```

(`agent_outputs` stays one row per finished text output; a drawing needs a row while it is in progress.)

- [ ] **Step 3:** Find out how to reach `gpt-image-2.6-flare`. Look up the `agents/models/ai-sdk` `routed()` docs and the AI Gateway catalog with Context7 or the Cloudflare docs MCP. The candidates, in order:
  1. `createAI({ binding: env.AI, id: 'moxia' }).routed(createOpenAI({ apiKey: 'unused' }).image('gpt-image-2.6-flare'))` (Unified Billing, no key);
  2. `env.AI.run('openai/gpt-image-2.6-flare', …, { gateway: { id: 'moxia' } })`.

  Implement `imageModel(env)` with the first one that works. Prove it with one call in `pnpm dev` (`generateImage`, size `1536x1024`, quality `low`, `prompt: 'a red cube on a table'`). This costs one image. Record the path you chose in ADR 0020's Consequences.

- [ ] **Step 4:** Apply the migration locally (`pnpm --filter @moxia/agent db:migrate:local`). Run `pnpm check && pnpm test`. Expected: pass. Commit `feat(agent): images bucket, image workflow binding, agent_images`.

### Task 3: Protocol

**Files:**

- Modify: `packages/protocol/src/messages.ts`, `packages/protocol/src/messages.test.ts`, `packages/protocol/src/rpc.ts`, `packages/protocol/src/index.ts`
- Create: `packages/protocol/src/images.ts`, `packages/protocol/src/images.test.ts`

**Interfaces (Produces):**

```ts
PROTOCOL_VERSION = 5
MAX_DRAWINGS_IN_PROGRESS = 10
IMAGE_IN_PROGRESS_MS = 300_000      // a pending drawing older than this counts as failed
// client
{ type: 'image-request', requestId: uuid }
{ type: 'image-share', imageId: uuid, position: vec3, quaternion: quat }
{ type: 'item-delete', itemId: string }
// grab / move / release: itemId = TEST_OBJECT_ID | uuid
// server
type ItemContent = { kind: 'cube' } | { kind: 'image'; imageId: string; aspect: number; sharedBy: string }
{ type: 'item', itemId, position, quaternion, heldBy, content: ItemContent }
{ type: 'item-removed', itemId: string, by: string }          // by: the deleter's name
// agent-output becomes a union on kind:
{ type: 'agent-output', requestId, kind: 'summary', status: 'streaming'|'done'|'error', text }
{ type: 'agent-output', requestId, kind: 'image', status: 'pending'|'done'|'error',
  imageId: string | null, reason: 'busy'|'no-conversation'|'failed'|null }
// images.ts (api ⇄ client)
type GalleryImage = { id; roomId; roomTitle: string|null; status: 'pending'|'done'|'error';
  reason: 'no-conversation'|'failed'|null; prompt: string; aspect: number|null; requestedAt: number }
type GalleryPage = { images: GalleryImage[]; next: number | null }   // next = requestedAt cursor
GALLERY_PAGE_SIZE = 30
// rpc.ts
type ImageRequest = { roomId: string; userId: string; requestId: string }
AgentRpc.drawImage(request: ImageRequest): Promise<void>
AgentRpc.imageForShare(userId: string, imageId: string): Promise<{ aspect: number } | null>
```

- [ ] **Step 1:** Write the failing tests in `messages.test.ts`:
  - `image-share` with a non-uuid `imageId` is null;
  - `grab` takes a uuid item id and still takes `test-object`;
  - an `agent-output` of kind `image` without `imageId` is rejected;
  - `item` without `content` is rejected.

  In `images.test.ts`, test that `galleryPage` parses a page with `next: null`.

- [ ] **Step 2:** Run `pnpm --filter @moxia/protocol test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep `AgentOutput` = the message without `type`, now a union, and add `ImageOutput = Extract<AgentOutput, { kind: 'image' }>`. `ItemState` gains `content`.
- [ ] **Step 4:** Run the tests. Expected: PASS. `pnpm check` now fails in room, agent and mr-web, where they build `item` without `content` and narrow `AgentOutput`. Fix those call sites minimally: the cube sends `content: { kind: 'cube' }`; summary code narrows on `kind === 'summary'`. Expected: `pnpm check && pnpm test` pass. Commit `feat(protocol): image messages, item content, v5`.

### Task 4: The agent: drawing, the gallery, sharing checks

**Files:**

- Create: `services/agent/src/image-store.ts`, `services/agent/src/image-store.test.ts`
- Modify: `services/agent/src/user-agent.ts`, `services/agent/src/user-agent.test.ts`, `services/agent/test/fake-room.ts`

**Interfaces:**

- Consumes: Task 3 types, `env.IMAGE_WORKFLOW`, `env.DB`.
- Produces:

```ts
class ImageStore {
  constructor(db: D1Database)
  start(row: { id; userId; roomId; requestId; model; requestedAt }): Promise<void>   // status pending
  finish(id: string, result: { status: 'done'; prompt; width; height; completedAt }
                           | { status: 'error'; reason: 'no-conversation'|'failed'; prompt; completedAt }): Promise<void>
  inProgress(userId: string, since: number): Promise<number>   // pending rows requested after `since`
  get(userId: string, id: string): Promise<ImageRow | null>
}
// UserAgent
drawImage(request: ImageRequest): Promise<void>
imageForShare(userId: string, imageId: string): Promise<{ aspect: number } | null>
onWorkflowComplete(name, id, result: ImageResult): Promise<void>
onWorkflowError(name, id, error: string): Promise<void>
type ImageParams = { imageId; userId; roomId; requestId }        // Workflow params
type ImageResult = { status: 'done'; prompt; width; height }
                 | { status: 'error'; reason: 'no-conversation'; prompt: '' }
// UserAgent seam for tests:
startWorkflow: (params: ImageParams) => Promise<void> = (p) => this.runWorkflow('IMAGE_WORKFLOW', p, { id: p.imageId }).then(() => {})
```

- [ ] **Step 1:** Write the failing tests. `image-store.test.ts` uses the real D1 in the test pool:
  - `start then finish done is listed with its size`;
  - `inProgress counts only pending rows after since`.

  `user-agent.test.ts` uses `FakeRoom` and a recorded `startWorkflow`:
  - `drawImage records pending, starts one workflow, and delivers pending with the image id`;
  - `the 11th drawing in progress is refused with reason busy and starts nothing`;
  - `an in-progress drawing older than IMAGE_IN_PROGRESS_MS no longer counts and lists as error`. The listing side is asserted in Task 7. Here assert only that it no longer counts.
  - `onWorkflowComplete records done and delivers done to the room it was asked from`;
  - `onWorkflowError records error reason failed and delivers error`;
  - `a drawing finished after its user left is recorded and delivery failures are ignored` (`failDeliver` set);
  - `imageForShare returns the aspect for the owner's done picture, null for another user's, a pending one, or an unknown id`.

- [ ] **Step 2:** Run `pnpm --filter @moxia/agent test`. Expected: FAIL.
- [ ] **Step 3:** Implement. `drawImage` makes `imageId = crypto.randomUUID()`. It counts `inProgress(userId, now - IMAGE_IN_PROGRESS_MS)`. At 10 or more it delivers `error`/`busy` with `imageId: null` and stops. Otherwise it calls `start`, then `startWorkflow`, then delivers `pending`. If `startWorkflow` throws, it calls `finish` with error `failed` and delivers `error`. The callbacks find the row by `workflowId` (= `imageId`). `aspect = width / height`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit `feat(agent): draw images through a workflow, gallery references`.

### Task 5: The image Workflow

**Files:**

- Create: `services/agent/src/image-prompt.ts`, `services/agent/src/image-prompt.test.ts`
- Modify: `services/agent/src/image-workflow.ts`, add `services/agent/src/image-workflow.test.ts`

**Interfaces:**

- Consumes: `ImageParams`, `ImageResult` (Task 4), `MODELS.image`, `imageModel(env)`, `thinkingModel(env)`, `roomStub(env, roomId).transcript`.
- Produces: `class ImageWorkflow extends AgentWorkflow<UserAgent, ImageParams>`; `imagePrompt(lines: TranscriptLine[]): { system: string; prompt: string }`; `IMAGE = { transcriptLimit: 200, size: '1536x1024', quality: 'low' }` in `models.ts`.

- [ ] **Step 1:** Write the failing tests.
  - `image-prompt.test.ts`: the prompt includes the latest lines with speakers; the system text asks for one picture of the idea being discussed now, no text in the picture, and an answer of one paragraph.
  - `image-workflow.test.ts`: use the Workflows test helpers from `@cloudflare/vitest-plugin` (look up `introspectWorkflowInstance` / `cloudflare:test` workflow APIs). Mock the models with the AI SDK's `MockLanguageModelV4` / `MockImageModelV4`. Tests:
    - `writes images/<imageId> once and reports done with prompt and size`;
    - `with no conversation reports error no-conversation without calling a model`;
    - `the generate step retries at most once`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/agent test`. Expected: FAIL.
- [ ] **Step 3:** Implement `run(event, step)` with these steps:
  1. `step.do('prompt', …)` returns the prompt string, or `''` with no lines;
  2. `''` → `step.reportComplete({ status: 'error', reason: 'no-conversation', prompt: '' })`;
  3. `step.do('generate-and-store', { retries: { limit: 1, delay: '5 seconds' } }, …)` calls `generateImage`, puts the bytes to `env.IMAGES` at `images/${imageId}` with `contentType: 'image/png'` (or the model's media type), and returns `{ width, height }`. Bytes never leave the step.
  4. `step.reportComplete({ status: 'done', prompt, width, height })`.

  Models go through overridable seams for tests, as `UserAgent.model` does. Unhandled errors reach `onWorkflowError` through the SDK.

- [ ] **Step 4:** Run the tests. Expected: PASS. (The first real run is Task 12's end-to-end test.) Commit `feat(agent): the image workflow`.

### Task 6: The room: forwarding, panels, the share log

**Files:**

- Create: `services/room/migrations/0003_shared_items.sql`, `services/room/src/shared-panels.ts`, `services/room/src/shared-panels.test.ts`, `services/room/src/share-log.ts`, `services/room/src/share-log.test.ts`
- Modify: `services/room/src/room.ts`, `services/room/src/room.test.ts`, `services/room/test/fake-agent.ts`

**Interfaces:**

- Consumes: Task 3 messages, `AgentRpc.drawImage`, `AgentRpc.imageForShare`.
- Produces:

```ts
class SharedPanels {          // DO storage, key 'panels', Map<itemId, ItemState>
  constructor(storage: DurableObjectStorage)
  all(): Promise<ItemState[]>
  add(state: ItemState): Promise<ItemState>
  grab / move / release / dropHeldBy  — same contracts as TestObject, by itemId
  remove(itemId: string): Promise<boolean>   // false when already gone
  clear(): Promise<void>
}
class ShareLog {              // D1 shared_items
  constructor(db: D1Database)
  shared(row: { id; roomId; imageId; sharedBy: userId; sharedAt }): Promise<void>
  deleted(id: string, by: userId, at: number): Promise<void>
}
```

```sql
-- Pictures shared into rooms (spec 0011): the room log's record of each share, by
-- reference to images/<image_id>. Written only by the Room DO. Kept for good.
CREATE TABLE shared_items (
  id TEXT PRIMARY KEY NOT NULL,
  room_id TEXT NOT NULL REFERENCES rooms (id),
  kind TEXT NOT NULL,
  image_id TEXT NOT NULL,
  shared_by TEXT NOT NULL,
  shared_at INTEGER NOT NULL,
  deleted_by TEXT,
  deleted_at INTEGER
);
CREATE INDEX shared_items_room ON shared_items (room_id, shared_at);
CREATE INDEX shared_items_image ON shared_items (image_id);
```

- [ ] **Step 1:** Write the failing tests in `room.test.ts`, following the summary tests' fake-agent pattern:
  - `image-request asks the user's agent and does not wait`;
  - `an agent that cannot start a drawing gives the asker an image error failed`;
  - `image-share of the user's done picture adds a panel at the sent pose, logs it, and sends it to everyone with the sharer's name`;
  - `refuses to share a picture the user does not own or that is not done` (`imageForShare` returns null: nothing is broadcast or logged);
  - `two shares of one picture make two panels`;
  - `anyone can grab, move and release a panel; one holder at a time`;
  - `item-delete by any participant removes the panel for everyone, logs deleted_by, and sends item-removed with the name`;
  - `delete wins over a held panel; later moves are ignored`;
  - `deleting a panel that is gone does nothing`;
  - `item-delete of the cube is ignored`;
  - `on join every panel and the cube are sent`;
  - `the room empties: panels are cleared; log rows stay`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/room test`. Expected: FAIL.
- [ ] **Step 3:** Implement. `handle` routes `grab`/`move`/`release` to `testObject` when `itemId === TEST_OBJECT_ID`, and otherwise to `panels`. `image-share` awaits `imageForShare` and refuses on `null` or a throw. Panel `itemId = crypto.randomUUID()`. `left()` clears panels with the cube when the room empties, and otherwise drops what the leaver held. A log write that fails is logged to the console. It does not stop the broadcast.
- [ ] **Step 4:** Apply the migration locally (`pnpm --filter @moxia/room db:migrate:local`). Run the tests. Expected: PASS. Commit `feat(room): shared picture panels and their log`.

### Task 7: api: pictures and the gallery list

**Files:**

- Create: `services/api/src/images.ts`, `services/api/src/images.test.ts`
- Modify: `services/api/src/index.ts`, `services/api/test/apply-migrations.ts` (also apply agent's migrations to `AGENT_DB`)

**Interfaces:**

- Produces: `GET /images/:imageId` returns the bytes with their content type and `Cache-Control: private, max-age=31536000, immutable`. `GET /me/images?before=<ms>` returns a `GalleryPage`. Both are behind `requireUser`.

- [ ] **Step 1:** Write the failing tests:
  - `the owner gets their picture`;
  - `another user gets 404 until it is shared, then 200`;
  - `an unknown id is 404, the same as a forbidden one`;
  - `a deleted share still makes the picture readable` (the log keeps it);
  - `the gallery lists only the user's pictures, newest first, 30 a page with next`;
  - `before pages on`;
  - `room titles come from moxia-room`;
  - `a pending drawing older than IMAGE_IN_PROGRESS_MS lists as error failed`;
  - `the prompt is in the owner's list`;
  - `no session is 401`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/api test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Read `agent_images` from `AGENT_DB` and `shared_items` and `rooms` from `ROOM_DB` (two queries; no cross-database join). A non-uuid id is 404.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit `feat(api): serve pictures and the gallery`.

### Task 8: Client state: gallery, panels, placement, sending

**Files:**

- Create: `apps/mr-web/src/room/gallery.ts` (+test), `apps/mr-web/src/room/panels.ts` (+test), `apps/mr-web/src/room/panel-placement.ts` (+test), `apps/mr-web/src/room/images-api.ts` (+test)
- Modify: `apps/mr-web/src/room/room-link.ts` (+test), `apps/mr-web/src/room/room-connection.ts` (`onItemRemoved`), `apps/mr-web/src/room/agent-outputs.ts` (summary only)

**Interfaces:**

- Produces:

```ts
class Gallery {                 // newest first; subscribe(listener) like SummaryControl
  load(page: GalleryPage): void           // appends, de-duplicates by id
  apply(output: ImageOutput): void        // pending adds a slot; done/error update it
  readonly items: GalleryItem[]           // GalleryImage plus slots for requests not yet given an id
  readonly next: number | null
}
class Panels { apply(item: ItemMessage): void; remove(itemId): void; readonly all: ItemState[] }
function placePanel(input: { heads: Vec3[]; sharer: Pose | null; panels: { position: Vec3; width: number }[];
  width: number }): Pose
RoomLink.requestImage(): string                       // returns requestId; always sends
RoomLink.shareImage(imageId: string, pose: Pose): void
RoomLink.deletePanel(itemId: string): void
imagesApi.page(before?: number): Promise<GalleryPage>
imagesApi.objectUrl(imageId: string): Promise<string>  // cached per id; revoked on dispose
```

- [ ] **Step 1:** Write the failing tests.
  - `panel-placement.test.ts`, numbers from the Global Constraints rule:
    - two heads at `[-0.5,1.6,0]` and `[0.5,1.6,0]`, sharer the first: the panel is at x≈0, y≈1.65, |z|≈0.6, on the sharer's right, facing the centre;
    - three heads around a circle: the panel is in the widest gap;
    - alone: 1 m ahead of the sharer;
    - no sharer pose: `[0,1,-1]`;
    - a second panel steps sideways and does not overlap the first.
  - `gallery.test.ts`:
    - pending then done in order;
    - busy error shows a slot with reason busy;
    - a page loaded after a live pending does not duplicate it.
  - `panels.test.ts`: remove, then a late `item` for it is ignored.
  - `room-link.test.ts`: the three new sends.
- [ ] **Step 2:** Run `pnpm --filter mr-web test`. Expected: FAIL.
- [ ] **Step 3:** Implement. `placePanel` is the one algorithm the signature does not fix. Project the heads onto the floor and take their mean as the centre. Sort the angles of the heads around the centre. Pick the largest gap; on a tie, the one clockwise from the sharer, seen from above, which is the sharer's right. Place the panel along the gap's bisector at (max head radius + 0.6 m), at the mean head y + 0.05, with yaw facing the centre. Then step it along the tangent by `width + 0.1` until no existing panel is within `width` of it.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit `feat(mr-web): gallery, panels and placement state`.

### Task 9: Mockups (a gate: stop here until the user picks)

- [ ] **Step 1:** Make mockups following Horizon OS conventions, with two or three options each:
  - the Images page (Draw; the gallery grid or list; the in-progress and failed slots; room and time; the Share control; where the prompt shows);
  - a shared panel (attribution label, grab bar, delete button, and the confirmation placed away from the delete button);
  - the placement seen from above, with 2 and 3 people.

  Use the visual companion or an Artifact.

- [ ] **Step 2:** The user picks. Write the choices into spec 0011's Behavior and commit `docs: spec 0011 UI as chosen`. Tasks 10 and 11 follow those choices.

### Task 10: The room's 2D page

**Files:**

- Modify: `apps/mr-web/src/pages/scene-page.tsx` (+test), `apps/mr-web/src/scene/scene-controls.ts`
- Create: `apps/mr-web/src/pages/gallery-list.tsx` (+test), `apps/mr-web/src/pages/panel-list.tsx` (+test)

- [ ] **Step 1:** Write the failing tests:
  - 「画像」 calls `requestImage`;
  - the gallery lists slots with 「描いています…」 / 「描けませんでした」 / 「同時に描けるのは10枚までです」 / 「まだ会話がありません。」;
  - 「共有」 on a done picture calls `shareImage` with `placePanel(...)` for no head;
  - each panel shows 「<name>さんが共有」;
  - 削除 opens a confirmation, and only its 削除 calls `deletePanel`;
  - キャンセル does nothing.

  Expose `data-` attributes for e2e (`data-gallery-item`, `data-status`, `data-panel`).

- [ ] **Step 2:** Run the tests and see them fail. Implement. See them pass. Commit `feat(mr-web): images on the room page`.

### Task 11: In mixed reality: the Images page and panels

**Files:**

- Create: `apps/mr-web/src/scene/ui-strings.ts`, `apps/mr-web/src/scene/panel.ts`, `apps/mr-web/src/scene/images-page.tsx` (+test)
- Modify: `apps/mr-web/src/scene/window-content.ts` (+test: `Page` gains `'images'`), `apps/mr-web/src/scene/user-window.ts`, `apps/mr-web/src/scene/start-scene.ts`, `apps/mr-web/src/scene/shared-item-component.ts`

Read `apps/mr-web/AGENTS.md`, `apps/mr-web/src/html-panel/AGENTS.md`, and the `iwsdk-grab` and `iwsdk-ui` skills first.

- [ ] **Step 1:** Write the failing tests:
  - `window-content.test.ts`: the images page renders when the gallery changes and not when heads move;
  - `images-page.test.tsx`: the slots and their Japanese text, as Task 10.
- [ ] **Step 2:** Implement, following Task 9's choices.
  - Move every existing UIKit string into `ui-strings.ts`.
  - The generic `Panel` takes a pose, a width, an aspect, and an HTML content element. It has the window's bar to grab (ADR 0029), a Delete button, and a confirmation.
  - Picture panels use `Panel` with `<img src=objectUrl>` and the label.
  - Without `html-in-canvas`, the frame shows and its text says the content needs it.
  - Draw is disabled in immersive sessions without the feature, as Summary is.
- [ ] **Step 3:** Run `pnpm check && pnpm test`. Expected: pass. Check in the managed browser with `iwsdk xr` (enter XR, open Images, press Draw, Share, grab, Delete, confirm), as `apps/mr-web/AGENTS.md` describes. Commit `feat(mr-web): images page and shared panels in mixed reality`.

### Task 12: End to end

**Files:**

- Create: `e2e/tests/images.spec.ts`

- [ ] **Step 1:** Write the tests, following `summary.spec.ts`. Each run makes one real image, which costs a little.
  - A and B are in a room and A has spoken (use the speech fixture as `speech.spec.ts` does, or seed an utterance as `room-log.ts` allows). A presses 「画像」. A's gallery shows a slot that becomes done within 120 s, and B's gallery stays empty.
  - B fetching A's picture directly gets 404.
  - A shares. Both pages list one panel 「<A>さんが共有」, and B can now fetch the picture.
  - B deletes with the confirmation. Both pages list no panels, and A's gallery still has the picture.
- [ ] **Step 2:** Run `pnpm e2e` (against `pnpm dev`; run `iwsdk xr exit` first). Expected: pass. Commit `test(e2e): images from the agent, shared and deleted`.

### Task 13: Production readiness

- [ ] **Step 1:** Create the production bucket `moxia-images` with `cf` (look up the R2 command with `cf cli search r2`). Run `pnpm --filter @moxia/agent db:migrate:remote` and `pnpm --filter @moxia/room db:migrate:remote`. Ask the user before each of these: they change production.
- [ ] **Step 2:** Mark ADR 0013 Accepted (implemented) and spec 0011's checked criteria. Update the README's feature list. Run `pnpm check && pnpm test`. Commit. Open the PR. After the merge deploys, run `pnpm e2e:prod`.
