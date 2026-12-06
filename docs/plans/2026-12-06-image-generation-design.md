# Images from your agent, shared into the room: design

- Date: 2026-12-06
- Status: Draft (approved approach: A, Workflows)
- Related: spec 0001 (shared space, the cube), spec 0002 (rooms), spec 0005 (room log),
  spec 0009 (summary), spec 0010 (the user window), ADR 0007, ADR 0010, ADR 0013
  (Workflows), ADR 0020 (models), ADR 0024 (one writer per database), ADR 0028 (what an
  agent makes), ADR 0029 (no rays), ADR 0030 (UIKit operates, HTML draws),
  `docs/architecture.md` rule 7

## Intent

People in a room talk about ideas that are easier to see than to describe. Each user can ask
their own agent to draw the idea being discussed right now. The picture comes back to that
user only, into a gallery of everything their agent has drawn for them, in any room. When
they like one, they put it into the room they are in, even if it was drawn in another: it appears in the space between people, labelled with whose agent
drew it and who shared it. Several shared pictures stay side by side, so people can compare
them: "yours looked like this, the earlier one like that".

## Goals

1. **One button to draw.** The user window (spec 0010) gets a fourth page, Images, with a
   "Draw" (「描く」) button. The agent reads the recent conversation, decides what to draw
   (the idea being discussed now), and generates one picture. The user types nothing. The
   room's 2D page gets an 「画像」 button that does the same, for desktop, the emulator and
   end-to-end tests.
2. **The user's gallery.** The gallery belongs to the user, like their agent: it lasts as
   long as the user and is the same in every room. The Images page lists every picture the
   user's agent has drawn for them, in any room, newest first; it loads the latest few
   dozen and more as the user scrolls to the end. Each picture shows, small, the room it
   was drawn in and when, and has a "Share" (「共有」) button. While a picture is being
   drawn, the newest slot shows 「描いています…」; a failure shows 「描けませんでした」 there.
   The pictures are the user's own: they are kept in the agent's scope (ADR 0028),
   whatever happens to shared copies.
3. **Sharing is the user's approval.** Pressing Share is the approval of architecture rule
   7: only then does the picture reach anyone else. Only the user whose agent drew a picture
   can share it, into whichever room they are in now. Only the picture and its attribution
   reach the room: the prompt the agent wrote from the conversation it was drawn in never
   leaves the agent's scope, so one room's conversation does not leak into another. Auto
   mode is not part of this feature (it stays off; no setting yet).
4. **Shared pictures belong to everyone in the room.** A shared picture appears in the space
   between people as a flat panel with a label 「<owner>さんのエージェントが作成・<sharer>さん
   が共有」 (owner and sharer are the same user in this feature, but the two names are
   kept separately). Any participant can grab and move any shared picture, and delete it
   from the space. Deleting takes two presses: a delete button, then a confirmation
   (「この画像を空間から削除しますか？」 削除／キャンセル).
5. **Many pictures at once.** Every share adds a new panel; none replaces another. A new
   panel appears between the participants, a little below eye level, beside the panels
   already there so it overlaps none of them.
6. **Deleting from the space only.** Deleting a shared picture removes it from the space for
   everyone. The owner's gallery keeps it, and the owner can share it again (a new panel).
7. **The room log records sharing.** Who shared which picture when, and who deleted it when,
   are kept in the room's log for good (spec 0005's log, architecture "a room keeps its
   log"). Panels in the space last for the room session: the room clears them when the last
   participant leaves, as it does the cube.
8. **Shared panels are visible without `html-in-canvas`.** They are plain textured planes,
   so anyone in the room sees them even without Quest Browser's experiments flag. The
   gallery page draws its thumbnails with HTML (ADR 0030), so it needs the flag, like the
   Summary page; without it, the Images page says so and Draw is disabled in immersive
   sessions.

## Non-goals

- Telling the agent what to draw (by voice or text). The prompt is the agent's; asking by
  voice is a later feature.
- Auto mode (the agent sharing without asking), and its setting.
- Deleting pictures from the gallery (the user's own storage). Later.
- Showing the prompt, or anything else from the conversation a picture was drawn in, to
  anyone but its owner.
- The agent deciding by itself to draw. Only the button starts a drawing.
- Editing, regenerating variants of, or captioning a picture beyond its attribution.
- Other participants' agents reading shared pictures, or pictures entering long-term memory
  (spec 0004).
- Remembering where panels were between room sessions.

## Anti-goals

- **An agent's picture shown to others without its user's approval** (rule 7). No path from
  generation to the room may skip the Share press.
- **A shared picture someone cannot clear away.** Every participant can move and delete
  every shared picture.
- **One mistaken press deleting a picture.** Delete always asks first, and the confirmation
  is not where the delete button was (the ✕ on earlier windows was easy to hit by mistake).
- **A picture covering the face of the person you are talking to.** New panels go below eye
  level and beside each other, never in front of a participant's head.
- **Private pictures readable by others.** A gallery picture is served only to its owner.
- **A slow or failed drawing disturbing the room.** Captions, summaries and grabbing carry
  on while a picture is drawn or fails.

## Constraints

- Generation takes tens of seconds and costs money per call; a retried generation costs
  again (ADR 0013: retry limits per step).
- ADR 0013 decided long jobs are Workflows (`AgentWorkflow`, `agents/workflows`); this is
  the first Workflow and the first R2 use in Moxia. Workflows and R2 need bindings in each
  `cloudflare.config.ts` concerned, local support in workerd, and the test setup
  (`@cloudflare/vitest-plugin`).
- One writer per store (ADR 0010, 0024, 0028): the agent (and its Workflow) writes the
  agent's outputs and the gallery's image files; the room writes the room log and the
  shared copies. "Sharing is pasting" (ADR 0028): sharing copies the picture into the room's
  scope; the room never reads the agent's database.
- The agent does not know about XR (rule 1): it says "this picture is ready for this user";
  the client decides where it goes.
- One WebSocket per client (ADR 0014); images themselves are fetched over HTTPS from api,
  never sent through the socket.
- Only the requester's connections receive gallery messages (rule 6, ADR 0028 delivery).
- Models are configuration (ADR 0020): the picture is drawn by `model.image`
  (`gpt-image-2.6-flare`); the prompt is written by the `think` model. Both through the AI
  Gateway (ADR 0007).
- Buttons are pressed by a fingertip or a controller's tip, and moving is a grab (ADR 0029).
  Buttons are at least 2 cm.
- `moxia` is public: nothing here about why the feature exists beyond the product.

## Approaches

Where the picture is generated:

- **A. A Workflow started by the agent (chosen).** Draw → the Agent DO starts an image
  Workflow → steps: read the conversation and write the image prompt; generate the image;
  store it in R2; report to the agent → the agent records the output and tells its user's
  connections through the room. ADR 0013's design. Each step retries on its own and the job
  resumes after a deploy or eviction. More to build now (the Workflow class, bindings, test
  setup), but writing memories (ADR 0015) and later agent-initiated background work reuse
  it. The user chose A for that reason: the agent will do more work asynchronously.
- **B. Inside the Agent DO**, like the summary (`keepAlive`, call the model, store to R2).
  Least to build, but against ADR 0013: a deploy or crash loses the job, retries are
  hand-written, and the Workflow would come in later anyway.
- Not considered further: generating in the client (rule 8, no keys in clients); a separate
  media service (architecture "Deferred": no load to justify it).

## The design, as decided

### Flow

1. **Draw.** Client → room: `image-request { requestId }`. The room asks the user's agent
   (`AgentRpc.drawImage({ roomId, userId, requestId })`) and returns; the agent starts the
   image Workflow and tells its user `pending` through `RoomRpc.deliver`. One drawing per
   user per room at a time: a second request while one runs is refused, and only the
   device that asked is told it failed (as spec 0009).
2. **Workflow steps** (each a `step.do` with its own retry limit; the generation step
   retries at most once):
   1. read the room's recent transcript (through the agent/room RPC) and have the `think`
      model write one image prompt about the idea being discussed now;
   2. generate the image with `model.image`;
   3. write it to R2 under the agent's prefix and return the key (small values only between
      steps);
   4. report done (or error) to the agent.
3. **Agent records and tells.** The agent writes one `agent_outputs` row (kind `image`,
   status, the prompt as `text`, the R2 key, model, times) and delivers `done` with the
   picture's id to its user's connections in the room. With no prompt text available
   (no conversation yet), the agent ends at once with 「まだ会話がありません。」 as an error
   the gallery shows, without calling a model.
4. **Gallery.** On joining (and on reload) the client asks api for this user's pictures,
   newest first, a page at a time (each with its room's title and time); new pictures
   arrive through `agent-output` while in a room. Thumbnails and full pictures are fetched
   from api with the session token.
5. **Share.** Client → room: `image-share { imageId, position, quaternion }`. The sharer's
   client computes the pose from the placement rule (it knows every head and panel; the
   room stores no head poses, ADR 0010), as it already sends poses for `move`. The room
   asks the user's agent for that picture (`AgentRpc.imageForShare(userId, imageId)`:
   checks the owner, returns the bytes or a short-lived handle), copies it under the room's
   prefix in R2, writes a log row (shared), adds a shared item to its session state at that
   pose, and broadcasts it to everyone. The agent never writes room data; the room never
   reads the agent's database.
6. **Move.** Shared pictures use the cube's grab / move / release, generalised from the one
   `test-object` id to any item id. One holder at a time.
7. **Delete.** Client → room: `item-delete { itemId }` (sent only after the confirmation on
   the client). Any participant may delete. The room removes the item from session state,
   writes a log row (deleted, by whom), and broadcasts the removal. The room's R2 copy stays
   (the log points at it).
8. **Room empties.** The room clears shared items from session state, as it clears the cube.
   Log rows and R2 copies stay.

### Where things are kept

| What | Where | Written by | Lifetime |
| --- | --- | --- | --- |
| Gallery picture files | R2, agent prefix (`agents/<userId>/<imageId>`) | agent's Workflow | kept |
| Gallery records | D1 `moxia-agent`, `agent_outputs` (kind `image`, plus the R2 key) | agent | kept |
| Shared copies | R2, room prefix (`rooms/<roomId>/<itemId>`) | room | kept |
| Share and delete log | D1 `moxia-room`, a new table of shared items (id, room, kind, R2 key, owner, sharer, shared at, deleted by, deleted at) | room | kept |
| Panels in the space (pose, holder) | Room DO storage | room | the room session |

### Serving pictures

- api gets read access to the bucket and two routes behind `requireUser`:
  - the user's own gallery picture: only when the signed-in user is its owner;
  - a room's shared picture: to any signed-in user, as rooms are open to every signed-in
    user (spec 0002).
- And one route for the gallery list: this user's pictures in any room, newest first,
  paged, with each picture's room title and time.
- The client fetches with the bearer token, turns the bytes into a texture (shared panels)
  or an object URL inside the HTML page (gallery thumbnails).

### Protocol

`PROTOCOL_VERSION` is bumped (breaking: `itemId` stops being one literal).

- Client: `image-request { requestId }`, `image-share { imageId }`,
  `item-delete { itemId }`; `grab` / `move` / `release` take any item id.
- Server: `agent-output` gains kind `image` with status `pending` / `done` / `error` and the
  picture's id (the user's connections only); `item` carries the item's kind, and for a
  picture its URL path, aspect ratio, owner's and sharer's names; a new `item-removed
  { itemId, by }`. On join, every current item is sent.
- RPC: `AgentRpc.drawImage`, `AgentRpc.imageForShare`; the Workflow reports back to its
  agent through the Agents SDK's workflow callbacks.

### Client

- **Images page** in the user window (spec 0010's menu: Summary, Captions, Status, and now
  Images). The gallery is HTML drawn with HTML-in-Canvas (ADR 0030); Draw and each Share
  are UIKit buttons. The page scrolls like the summary.
- **Shared panels** are textured planes in the scene with the attribution label under them,
  a grab handle (as the window's bar, ADR 0029), and a delete button that opens a
  confirmation on the panel; the confirmation's 削除 button is not where the delete button
  was.
- **Placement**: a new panel goes at the midpoint between the participants' heads (or 1 m in
  front of the sharer when alone), about 15 cm below the lower head, facing the sharer, and
  steps sideways until it overlaps no other panel. The sharer's client computes it (see
  Flow 5). From the room's 2D page, which has no head, it uses the cube's starting place
  (1 m in front of the room origin) and steps sideways the same way. (Builder's call,
  checked by the design review.)
- **2D page**: 「画像」 next to 「要約」; the gallery and shared pictures are listed as plain
  images with their Share and 削除 buttons, for desktop and end-to-end tests.
- **Before building any of this UI**, show mockups (Horizon OS conventions) of the Images
  page, a shared panel with its label and delete, and the confirmation, and let the user
  pick.

### Documents to change

- A new spec (`docs/specs/0011-…`) with behaviour and acceptance criteria from this design,
  written before code.
- ADR 0013: status to implemented when done. ADR 0028: kind `image`, R2 alongside D1, the
  share copy. `docs/architecture.md`: data flow (R2 now real), the room's shared items.
- spec 0010: the fourth page.

## Left to the builder

- Image size, quality and format (favour a fast, small landscape picture; one size for both
  thumbnail and panel unless thumbnails prove slow), and the panel's physical size.
- The image prompt's wording, and how many utterances it reads (the summary reads 200).
- The exact Agents SDK API for `AgentWorkflow` and its callbacks, and whether the AI binding
  reaches `gpt-image-2.6-flare` through the gateway or the OpenAI provider does (check the
  docs; ADR 0020 says through the gateway).
- Timeouts per side, in the pattern of the summary's three limits.
- One bucket with two prefixes, or two buckets, as long as each prefix has one writer.
- Names of messages, RPCs, tables and files.
