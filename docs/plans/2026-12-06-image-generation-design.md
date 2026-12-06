# Images from your agent, shared into the room: design

- Date: 2026-12-06
- Status: Approved (2026-12-06)
- Related: spec 0001 (shared space, the cube), spec 0002 (rooms), spec 0005 (room log),
  spec 0009 (summary), spec 0010 (the user window), ADR 0007, ADR 0010, ADR 0013
  (Workflows), ADR 0020 (models), ADR 0024 (one writer per database), ADR 0028 (what an
  agent makes), ADR 0029 (no rays), ADR 0030 (UIKit operates, HTML draws),
  `docs/architecture.md` rule 7

## Intent

People in a room talk about ideas that are easier to see than to describe. Each user can ask
their own agent to draw the idea being discussed right now. The picture comes back to that
user only, into their gallery: everything their agent has drawn for them, in any room, kept
like a hand of cards they carry from room to room. When they like one, they put it into the
room they are in, even if it was drawn in another. It appears beside the people in the room,
like a whiteboard they both turn to, labelled with who shared it. Several shared pictures
stay side by side, so people can compare them: "yours looked like this, the earlier one
like that".

## Goals

1. **One button to draw.** The user window (spec 0010) gets a fourth page, Images, with a
   Draw button. The agent reads the recent conversation, decides what to draw (the idea
   being discussed now), and generates one picture. The user types nothing. The room's 2D
   page gets an 「画像」 button that does the same, for desktop, the emulator and end-to-end
   tests.
2. **Drawings run in parallel.** Each press starts its own drawing; the user can press
   again while earlier ones are still being drawn, up to 10 drawings in progress per user.
   An 11th press is refused and the user is told why. Each drawing in progress has its own
   slot in the gallery (「描いています…」), which becomes the picture or 「描けませんでした」.
3. **The gallery belongs to the user.** Like their agent, it lasts as long as the user and
   is the same in every room. The Images page lists every picture the user's agent has drawn
   for them, in any room, newest first; it loads the latest few dozen and more as the user
   scrolls to the end. Each picture shows, small, the room it was drawn in and when, and has
   a Share button. The owner can also see the prompt the agent wrote for a picture.
4. **Sharing is the user's approval.** Pressing Share is the approval of architecture rule
   7: only then does anyone else see the picture. Only the user whose agent drew a picture
   can share it, into whichever room they are in now. Only the picture and who shared it
   reach the room. The prompt, written from the conversation the picture was drawn in, stays
   with its owner, so one room's conversation does not leak into another. Auto mode is not
   part of this feature (it stays off; no setting yet).
5. **Shared pictures belong to everyone in the room.** A shared picture is a panel in the
   space with 「<sharer>さんが共有」 under it (that the agent drew it goes without saying: it
   is the only way a picture is made). Any participant can grab and move any shared panel,
   and delete it from the space. Deleting takes two presses: a delete button, then a
   confirmation whose Delete button is not where the first one was.
6. **Shared like a whiteboard.** A new panel goes at the edge of the group, not between
   people: in the widest gap around the group, just outside the people, at eye level or a
   little above, facing the group's centre, so everyone turns a little to look at the same
   face of it. With two people this is to the side of the line between them, about as far
   from each. It works the same for three or more. Later panels line up beside the earlier
   ones without overlapping, like sheets on a board. No panel is ever placed on the line
   between two people's heads.
7. **Many pictures at once.** Every share adds a new panel; none replaces another.
8. **Deleting from the space only.** Deleting a shared panel removes it from the space for
   everyone. The owner's gallery keeps the picture, and the owner can share it again (a new
   panel).
9. **The room log records sharing.** Who shared which picture when, and who deleted it when,
   are kept in the room's log for good (spec 0005's log). Panels in the space last for the
   room session: the room clears them when the last participant leaves, as it does the
   cube. A user alone in a room who reloads the page therefore empties the room; the
   pictures stay in their gallery and can be shared again.
10. **A panel is a generic part.** A shared picture is not an image-specific object: it is a
    panel, a UIKit frame (grab bar, delete, confirmation) around HTML content drawn with
    HTML-in-Canvas (ADR 0030). A picture with its label is the first kind of content; text
    and other content can use the same panel later. Like the summary, the content needs the
    browser's `html-in-canvas` feature; without it the frame shows and says the content
    needs it.
11. **UIKit text is English for now** (Draw, Share, Images, Delete, the confirmation),
    because UIKit has no Japanese glyphs yet (ADR 0030). UIKit is expected to get Japanese
    later, so its strings are kept in one place. HTML content (labels, gallery details) is
    Japanese.

## Non-goals

- Telling the agent what to draw (by voice or text). The prompt is the agent's; asking by
  voice is a later feature.
- Auto mode (the agent sharing without asking), and its setting.
- Removing pictures from a gallery, adding a picture someone else shared to one's own
  gallery, and deleting files nothing refers to any more. All later; the storage below is
  laid out for them.
- The agent deciding by itself to draw. Only the button starts a drawing.
- Editing, regenerating variants of, or captioning a picture beyond who shared it.
- Other participants' agents reading shared pictures, or pictures entering long-term memory
  (spec 0004).
- Remembering where panels were between room sessions.

## Anti-goals

- **An agent's picture shown to others without its user's approval** (rule 7). No path from
  generation to the room may skip the Share press.
- **A shared picture someone cannot clear away.** Every participant can move and delete
  every shared panel.
- **One mistaken press deleting a panel.** Delete always asks first.
- **A panel covering the face of the person you are talking to.**
- **A private picture or prompt readable by others.** A picture is served only to its owner
  until it has been shared into a room; a prompt is never served to anyone but its owner.
- **One user's removal affecting another's pictures** (once removing from galleries
  exists). A file is shared by reference, so removing one reference must never remove the
  file from under another.
- **A slow or failed drawing disturbing the room.** Captions, summaries and grabbing carry
  on while pictures are drawn or fail.
- **Image-specific UI parts** where the generic panel would do.

## Constraints

- Generation takes tens of seconds and costs money per call; a retried generation costs
  again (ADR 0013: retry limits per step). The cap of 10 drawings in progress per user is
  the cost guard.
- ADR 0013 decided long jobs are Workflows (`AgentWorkflow`, `agents/workflows`); this is
  the first Workflow and the first R2 use in Moxia. Workflows and R2 need bindings in each
  `cloudflare.config.ts` concerned, local support in workerd, and the test setup
  (`@cloudflare/vitest-plugin`).
- One writer per store (ADR 0010, 0024, 0028): the agent (and its Workflow) writes picture
  files and the agent's records; the room writes the room log and its session state. Each
  reads only what it owns; others ask through RPC. api only reads.
- The agent does not know about XR (rule 1): it says "this picture is ready for this user";
  the client decides where it goes.
- One WebSocket per client (ADR 0014); pictures themselves are fetched over HTTPS from api,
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
  store it in R2; report to the agent → the agent records it and tells its user's
  connections through the room. ADR 0013's design. Each step retries on its own and the job
  resumes after a deploy or eviction, and several drawings run side by side without holding
  the agent. More to build now (the Workflow class, bindings, test setup), but writing
  memories (ADR 0015) and later background work by the agent reuse it. The user chose A
  for that reason: the agent will do more work asynchronously.
- **B. Inside the Agent DO**, like the summary (`keepAlive`, call the model, store to R2).
  Least to build, but against ADR 0013: a deploy or crash loses the job, retries are
  hand-written, parallel drawings all keep one DO busy, and the Workflow would come in later
  anyway.
- Not considered further: generating in the client (rule 8, no keys in clients); a separate
  media service (architecture "Deferred": no load to justify it).

Where pictures are kept:

- **One file per picture, shared by reference (chosen).** A picture is written once and
  never changes. A gallery entry and a share are records that point at it. Nothing is
  copied, storage is not used twice, and adding a picture to another gallery later is one
  more reference. The user chose this.
- **A copy per share** ("sharing is pasting", ADR 0028 as written). Each room owns its own
  copy and nothing reaches across scopes, but every share duplicates the file, and the
  future "add to my gallery" would copy again. ADR 0028 changes accordingly.

## The design, as decided

### Storage: files belong to no one; references say who has them

- A picture's file is at `images/<imageId>` in one R2 bucket, written once by the image
  Workflow and never changed. The key has no user or room in it. R2 has no per-user
  ownership; who has a picture is said only by records in D1.
- **References** (each a row pointing at an `imageId`):
  - _in a gallery_: for now, the agent's record of the picture it drew for its user
    (`agent_outputs`, kind `image`). When adding others' pictures to one's gallery comes, a
    gallery table of its own takes this role.
  - _shared into a room_: the room's log row for that share.
- **Who may read a file**: its owner (a gallery reference), and any signed-in user once it
  has been shared into some room (rooms are open to every signed-in user, spec 0002).
- **Deleting** (later): removing a gallery entry or a share deletes only that reference. A
  file is deleted only when nothing refers to it any more, and that is done later in the
  background (a cron trigger, or a job queued when a reference goes), never synchronously
  with the removal. The room log keeps its
  rows for good, so a picture that was ever shared keeps its file. Not built now.

| What                                | Where                                                                                                                 | Written by         | Lifetime                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------ |
| Picture files                       | R2, `images/<imageId>`                                                                                                | the image Workflow | until nothing refers to it (cleanup later) |
| Gallery references, prompts, status | D1 `moxia-agent`, `agent_outputs` (kind `image`, image id, prompt as `text`, model, times)                            | agent              | kept                                       |
| Share and delete log                | D1 `moxia-room`, a new table of shared items (id, room, kind, image id, shared by, shared at, deleted by, deleted at) | room               | kept                                       |
| Panels in the space (pose, holder)  | Room DO storage                                                                                                       | room               | the room session                           |

### Flow

1. **Draw.** Client → room: `image-request { requestId }`. The room asks the user's agent
   (`AgentRpc.drawImage({ roomId, userId, requestId })`) and returns. The agent refuses
   past 10 drawings in progress for the user (the one Agent DO per user counts them);
   otherwise it records the drawing as in progress (so a reload still shows its slot),
   starts an image Workflow and tells its user `pending` through `RoomRpc.deliver`.
2. **Workflow steps** (each a `step.do` with its own retry limit; the generation step
   retries at most once):
   1. read the room's recent transcript and have the `think` model write one image prompt
      about the idea being discussed now; with no conversation yet, end as failed with
      「まだ会話がありません。」 without calling a model;
   2. generate the image with `model.image`;
   3. write it to `images/<imageId>` and return the id (small values only between steps);
   4. report done (or failed) to the agent.
3. **Agent records and tells.** The agent completes its record (status, prompt, image id,
   model, times) and delivers `done` or `error` with the picture's id to its user's
   connections in the room the drawing was asked from. If the user has left that room, the
   picture is in the gallery next time it is loaded.
4. **Gallery.** On joining (and on reload) the client asks api for this user's pictures,
   newest first, a page at a time, each with its room's title, its time and its status;
   new ones arrive through `agent-output` while in a room. Pictures are fetched from api
   with the session token.
5. **Share.** Client → room: `image-share { imageId, position, quaternion }`. The sharer's
   client computes the pose from the placement rule (it knows every head and panel; the
   room stores no head poses, ADR 0010), as it already sends poses for `move`. The room asks
   the user's agent whether the user owns that finished picture (`AgentRpc.ownsImage`,
   returning its aspect ratio), writes a log row (shared by), adds a panel to its session
   state at that pose, and broadcasts it to everyone. No file is copied. The agent never
   writes room data; the room never reads the agent's database.
6. **Move.** Panels use the cube's grab / move / release, generalised from the one
   `test-object` id to any item id. One holder at a time.
7. **Delete.** Client → room: `item-delete { itemId }`, sent only after the confirmation on
   the client. Any participant may delete. The room removes the panel from session state,
   writes the log row's deleted-by and time, and broadcasts the removal.
8. **Room empties.** The room clears panels from session state, as it clears the cube. Log
   rows and files stay.

### Serving pictures

- api gets read access to the bucket and to `moxia-agent`, and routes behind
  `requireUser`:
  - a picture by id: when the signed-in user owns it, or it has been shared into any room;
  - the gallery list: this user's pictures in any room, newest first, paged, with each
    one's room title, time and status, and its prompt (the list is the owner's only).
- The client fetches with the bearer token and hands the bytes to the HTML content as an
  object URL.

### Protocol

`PROTOCOL_VERSION` is bumped (breaking: `itemId` stops being one literal).

- Client: `image-request { requestId }`, `image-share { imageId, position, quaternion }`,
  `item-delete { itemId }`; `grab` / `move` / `release` take any item id.
- Server: `agent-output` gains kind `image` with status `pending` / `done` / `error` and the
  picture's id (the user's connections only); `item` carries the item's kind, and for a
  picture panel its image id, aspect ratio and the sharer's name; a new
  `item-removed { itemId, by }`. On join, every current item is sent.
- RPC: `AgentRpc.drawImage`, `AgentRpc.ownsImage`; the Workflow reports back to its agent
  through the Agents SDK's workflow callbacks.

### Client

- **Images page** in the user window (spec 0010's menu: Summary, Captions, Status, and now
  Images): Draw, and the gallery (HTML drawn with HTML-in-Canvas) with a Share control per
  picture. The page scrolls like the summary.
- **Panels** in the scene: the generic panel (Goal 10) with a grab bar as the window's
  (ADR 0029), a delete button, and the confirmation on the panel.
- **Placement** (computed by the sharer's client, Flow 5):
  - two or more people (any number): take the heads' centre on the floor plane and the
    direction of the widest angular gap between people seen from it (with two people, the
    gap's bisector is perpendicular to the line between them); place the panel along that
    direction just outside the farthest head, at eye level (the heads' mean height) or a
    little above, facing the centre;
  - alone: about 1 m in front of the sharer at eye level;
  - from the room's 2D page (no head): the cube's starting place, 1 m in front of the room
    origin;
  - each later panel steps sideways along the same row until it overlaps no other.
- **2D page**: 「画像」 next to 「要約」; the gallery and the room's panels as plain images
  with Share and Delete (with its confirmation), for desktop and end-to-end tests.
- **Before building any of this UI**, show mockups (Horizon OS conventions) of the Images
  page, a panel with its label, delete and confirmation, and the placement, and let the
  user pick.

### Documents to change

- A new spec (`docs/specs/0011-…`) with behaviour and acceptance criteria from this design,
  written before code.
- ADR 0028: kind `image`; sharing is by reference, not by copy; files in R2 shared by
  reference, with cleanup of unreferenced files planned.
- ADR 0013: status when the first Workflow is built.
- `docs/architecture.md`: data flow (R2 real), the room's panels, rule 3's wording on
  ownership of files.
- spec 0010: the fourth page.

## Left to the builder

- Image size, quality and format (favour a fast, small landscape picture; one size for both
  gallery and panel unless the gallery proves slow), and the panel's physical size.
- The image prompt's wording, and how many utterances it reads (the summary reads 200).
- The exact Agents SDK API for `AgentWorkflow` and its callbacks, and whether the AI binding
  reaches `gpt-image-2.6-flare` through the gateway or the OpenAI provider does (check the
  docs; ADR 0020 says through the gateway).
- Timeouts per side, in the pattern of the summary's three limits.
- With two people the two gaps are equal: pick one side consistently (for example the
  sharer's right). How much "a little above eye level" is, and how far outside the group.
- Cron or a queued job for the later cleanup of unreferenced files.
- Names of messages, RPCs, tables and files.
