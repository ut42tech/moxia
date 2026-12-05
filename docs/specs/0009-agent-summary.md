# 0009: Ask your agent for a summary

- Status: Draft
- Related: spec 0004 (agent memory), spec 0005 (room log), spec 0010 (the user window), ADR 0007,
  ADR 0027 (text panels), ADR 0028 (what an agent makes), ADR 0029 (no rays), ADR 0030 (UIKit
  operates, HTML draws)

## Goal

A user who loses track of a discussion asks their own agent to catch them up. The agent
reads the conversation so far and writes a short summary that only that user sees: what is
being discussed now, and how the conversation got there (who said what). The summary streams
in, so reading starts within a second or two.

## Behavior

1. The user presses "Summarize" on the Summary page of their window (spec 0010). On the
   room's 2D page, which
   desktop browsers, the emulator and end-to-end tests use, a 「要約」 button next to
   「MRに入る」 does the same.
2. The user's window (spec 0010) shows its Summary page, and the summary streams into it.
   The first line is what is being discussed now; below it is how the conversation got
   there, with speakers' names. The text keeps its line breaks. While it streams, the page
   shows the end of the text; dragging the text with a finger scrolls it and stops the
   following until the view is back at the end.
3. Only the requesting user sees the panel and its text. Nothing changes for anyone else.
4. Moving and resizing the window are spec 0010's: the text keeps its size and reflows to
   the new width; the height sets how much shows.
5. While a summary is being written, the request buttons are disabled. A new request after
   it finishes reuses the same panel and replaces its text.
6. If the summary cannot be written, the panel says 「要約できませんでした」 and the room
   carries on.
7. The summary needs the browser's `html-in-canvas` session feature (Quest Browser's WebXR
   experiments flag). If an immersive session does not have it, the Summary button is
   disabled, and the 2D page and the window say that summaries need that flag.
8. Outside mixed reality (desktop, before entering), the panel is drawn in the page's inline
   scene and fills as the summary streams. The feature check applies only to immersive
   sessions.
9. What the agent wrote is kept with the room it was made in and the times it was requested
   and finished (ADR 0028).

## Acceptance criteria

- [ ] On a headset in a normal room, the panel shows the first text within 3 s of pressing
      the button.
- [ ] Only the requester's client receives the summary; another user in the room receives
      nothing.
- [ ] With no rays in mixed reality, "Summarize" is pressed by a fingertip or a controller's
      tip, and the text reflows when the window is resized (spec 0010).
- [ ] While a long summary streams the window shows its end; dragging the text back stops
      the following; scrolling to the end resumes it.
- [ ] In mixed reality the window has the right proportions (not narrowed).
- [ ] The request buttons are disabled while a summary streams, and enabled again when it
      is done or has failed.
- [ ] When the session lacks `html-in-canvas`, the Summary button is disabled and the user
      is told why.
- [ ] A failed model call shows the failure on the panel and does not disturb the room.
- [ ] After a summary, one record exists in the agent's scope with its room, the requested
      and completed times and its text.
- [ ] A second request from the same user in the same room, while the first is streaming, is
      refused: the first carries on, and only the device that asked is told it failed.
- [ ] A request that gets no final answer (a lost connection, a stopped agent) ends as failed
      on the device after about two minutes, and the buttons are enabled again.
- [ ] On the room's 2D page, 「要約」 fills the panel's text as it streams, ending done.

## Out of scope

- The agent deciding by itself when to summarize.
- Rendering Markdown as rich text; the first version shows plain text.
- Long-term memory (spec 0004), and sharing a summary with the room.
- Cancelling a summary in progress.
