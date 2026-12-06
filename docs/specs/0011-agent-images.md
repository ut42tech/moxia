# 0011: Pictures from your agent, shared into the room

- Status: Draft
- Related: spec 0001 (shared space), spec 0002 (rooms), spec 0005 (room log), spec 0009
  (summary), spec 0010 (the user window), ADR 0013 (Workflows), ADR 0020 (models), ADR 0028
  (what an agent makes), ADR 0029 (no rays), ADR 0030 (UIKit operates, HTML draws),
  `docs/architecture.md` rule 7, `docs/plans/2026-12-06-image-generation-design.md`

## Goal

Ideas are often easier to see than to describe. A user asks their own agent to draw the idea
being discussed right now. The picture goes into the user's own gallery, which they carry
from room to room. When they like a picture, they put it into the room they are in, beside
the group like a whiteboard. Several shared pictures stay side by side so people can compare
them.

## Behavior

1. The user window (spec 0010) has a fourth page, Images, with a Draw button. On the room's
   2D page, an 「画像」 button next to 「要約」 does the same.
2. Pressing Draw makes the user's agent read the recent conversation, decide what to draw
   (the idea being discussed now), and draw one picture. The user types nothing. A slot
   appears at the top of the gallery with 「描いています…」. It becomes the picture, or
   「描けませんでした」 on failure, or 「まだ会話がありません。」 when nobody has spoken yet.
3. Drawings run in parallel: the user can press Draw again while earlier ones are being
   drawn, up to 10 in progress. The 11th press is refused with 「同時に描けるのは10枚までです」.
4. The Images page shows Draw and a pager (◀ page ▶) at the top, and the gallery as pages of
   up to six cells (three columns, two rows when they fit). Each cell is a picture, when it
   was drawn, and a Share button under it, laid out in UIKit; pages instead of scrolling,
   since UIKit would have to clip a scrolled list, which shifts per eye. Pictures are plain
   textures, so the page works without the `html-in-canvas` feature. A slot being drawn says
   "Drawing...", and a failed one its reason; neither has Share. (UIKit text is English for
   now.)
5. The gallery is the user's. It lasts as long as the user and is the same in every room. It
   lists every picture the user's agent has drawn for them, in any room, newest first, and
   loads more as the user scrolls to the end. Each picture shows, small, the room it was
   drawn in and when, and has a Share button. The owner can see the prompt the agent wrote
   for it. No one else sees a gallery or a prompt.
6. Pressing Share puts the picture into the room the user is in, even if it was drawn in
   another. That press is the user's approval: nothing the agent draws reaches anyone else
   without it. Only the picture and who shared it reach the room, never the prompt.
7. A shared picture is a panel in the space with 「<name>さんが共有」 under it. Each share adds
   a new panel; none replaces another. Sharing the same picture twice makes two panels.
8. A new panel goes at the edge of the group, not between people. It is in the widest gap
   around the group, just outside the people, at eye level or a little above, facing the
   group's centre, so everyone turns a little to look at the same face of it. With two
   people this is to the side of the line between them. Later panels line up beside the
   earlier ones without overlapping. Alone, the panel goes about 1 m in front of the user.
   From the 2D page, it goes 1 m in front of the room's origin.
9. Every participant can grab and move any panel (one holder at a time), and delete any
   panel. A Delete button sits above the panel's top-right corner. Pressing it lays a
   confirmation over the picture ("Delete this picture from the space?", Delete / Cancel);
   the confirmation's Delete is not where the first press was.
10. Deleting a panel removes it from the space for everyone. The picture stays in its owner's
    gallery and can be shared again.
11. The room's log keeps who shared which picture when, and who deleted it when, for good.
    Panels last for the room session: when the last participant leaves, the room clears them,
    as it does the cube.
12. A panel is a generic part: a frame to grab and delete, around content drawn as HTML. Like
    the summary, the content needs the browser's `html-in-canvas` feature; without it the
    frame shows and says so, and Draw is disabled in immersive sessions.
13. Buttons in the frame and the window are in English for now; texts drawn as HTML are in
    Japanese.

## Acceptance criteria

- [ ] Pressing Draw shows 「描いています…」 in the gallery, then the picture, within about 2
      minutes; another user in the room receives nothing.
- [ ] With nobody having spoken, the slot ends as 「まだ会話がありません。」 without a model call.
- [ ] Ten drawings can be in progress at once; the 11th is refused with
      「同時に描けるのは10枚までです」 and starts nothing.
- [ ] A drawing whose job died without reporting stops counting and shows as failed after
      5 minutes.
- [ ] A drawing that finishes after its user left the room appears in their gallery next
      time.
- [ ] The gallery lists the user's pictures from every room, newest first, with room and
      time, and pages on; the prompt is shown to the owner only.
- [ ] Before a picture is shared, only its owner can fetch it; after, any signed-in user can.
      An unknown id and a forbidden one both answer 404.
- [ ] Share adds a panel for everyone in the room with 「<name>さんが共有」; sharing twice adds
      two panels; a share of a picture that is not the sharer's, or not finished, adds
      nothing.
- [ ] A new panel is placed by the rule in Behavior 8 and overlaps no other panel.
- [ ] Any participant can move any panel; one holder at a time.
- [ ] Any participant can delete any panel after confirming; Cancel deletes nothing. The
      panel disappears for everyone; the owner's gallery keeps the picture.
- [ ] Two deletes of one panel, or a delete while someone holds it, remove it once; later
      moves of it are ignored.
- [ ] The room log has a row per share with who shared it and, once deleted, who deleted it.
- [ ] When the room empties, its panels are gone the next time someone joins.
- [ ] Without `html-in-canvas`, panels show their frame and say why the content is missing.

## Out of scope

- Telling the agent what to draw (by voice or text).
- Auto mode (the agent sharing without asking).
- Removing pictures from a gallery, adding someone else's shared picture to one's gallery,
  and removing files nothing refers to (done later, in the background).
- The agent deciding by itself to draw.
- Editing or regenerating a picture.
- Other agents reading shared pictures; pictures in long-term memory (spec 0004).
- Remembering where panels were between room sessions.
