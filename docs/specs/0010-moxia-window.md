# 0010: One window for the user's own things

- Status: Draft
- Related: spec 0001 (alignment status), spec 0005 (microphone, captions), spec 0007 (depth),
  spec 0008 (hand panel, superseded by this spec), spec 0009 (summary), ADR 0029 (no rays),
  ADR 0030 (UIKit operates, HTML draws)

## Goal

Everything that is the user's own (their agent's summary, captions, the microphone, the
room's status) is in one window that is always there in mixed reality and moves like a
Horizon OS window. The hand panel's small buttons were hard to press, and the summary had a
window of its own that could not be opened again once closed. The window is a companion,
like a tablet the user carries: it never moves on its own into their view, where it would
cover the face of the person they are talking to. The palm holds only one control, to bring
the window back; it is otherwise left for talking to the agent in a later feature.

## Behavior

1. On entering mixed reality, the user's window appears 0.5 to 0.6 m in front of them at
   chest height, its top edge about 10 cm below eye level, facing them, and stays for the
   whole session: it has no close button. Only that user sees it; nothing is synced.
2. It stays where it is: walking or turning never moves it. When the user turns the left
   palm toward their face and looks at it (within about 45° and 35°; it hides past about
   65° and 50°, so it does not flicker), one large button, "Bring here", appears beside the
   hand on the little-finger side, facing them. Pressing it with the other hand's fingertip
   (or a controller's tip) puts the window in front of their chest again, as on entering,
   at once; its size and page stay. The button shows nothing else and hides when the palm
   turns away or they look elsewhere.
3. On its left is a vertical menu: Summary, Captions, Images, Status, each an icon with a short
   label, and the microphone button at the bottom (it shows whether the microphone is on).
   The chosen page is highlighted and fills the rest of the window. When the window is
   narrow, the menu shows only the icons.
   - **Summary**: the agent's summary (spec 0009), and a button that asks for a new one.
     The button is disabled while a summary is written, and when the session cannot draw
     the summary (no `html-in-canvas`), where the page says why.
   - **Captions**: the latest caption of each person in the room, with names (spec 0005).
     Without `html-in-canvas` the page says it cannot show them.
   - **Images**: the user's gallery and a Draw button (spec 0011).
   - **Status**: whether the shared space is aligned (spec 0001), the space's id, depth
     (spec 0007), how many people are in the room, the microphone's state and its level
     against the threshold (spec 0005).
4. Under the window is a bar, as in Horizon OS. Grabbing the bar (a pinch with a hand, a
   squeeze with a controller) moves the window; it keeps facing the user while it moves.
   The window's face cannot be grabbed, and nothing on it but its buttons takes a press. A
   hand near the bar thickens it. No cursor dot is drawn where a hand meets the window.
5. Text that does not fit (the summary, captions) scrolls when a finger drags it; a thin
   marker on the right shows which part is visible. While a summary streams the window
   shows its end; dragging back stops that until the view is at the end again.
6. An arc just outside the window's bottom-right corner is grabbed to resize the window;
   the text keeps its size and reflows.
7. Asking for a summary (the window's button, or 「要約」 on the room's 2D page) shows the
   Summary page; it does not move the window.
8. The window's buttons are pressed by a fingertip or a controller's tip (ADR 0029).
9. From behind, the window and every shared panel show a plain card, so a panel never
   vanishes when someone walks around it; its content shows only from the front.
10. The room's 2D page and its status view are unchanged;
    outside mixed reality the window appears in the page's scene when a summary is asked.

## Acceptance criteria

- [ ] Entering mixed reality shows the window in front of the user, on the Summary page.
- [ ] Pressing Captions or Status in the menu shows that page; pressing the microphone
      button turns the microphone on or off, and Status shows it.
- [ ] Walking away or turning the head leaves the window where it is.
- [ ] Turning the left palm toward the face and looking at it shows the "Bring here" button;
      pressing it puts the window in front of the user's chest, below their eye line, with
      its size and page unchanged. Looking away or turning the palm away hides the button.
- [ ] Grabbing the bar moves the window, which keeps facing the user while it moves;
      grabbing the window's face does not move it.
- [ ] A finger dragging long text scrolls it without moving the window.
- [ ] Grabbing the arc outside the bottom-right corner resizes the window, and the text
      reflows.
- [ ] Asking for a summary shows the Summary page without moving the window.
- [ ] A finger anywhere on the window but its buttons and text (frame, title, around the
      bar) neither presses nor moves anything.
- [ ] Text and window sit on the same surface in both eyes (nothing is clipped by the
      renderer; see `apps/mr-web/src/html-panel/AGENTS.md`).

## Out of scope

- Talking to the agent (with the palm or otherwise); the palm holds only the "Bring here"
  button until then.
- Moving the window on its own (following the user), or remembering where the user put it
  relative to them.
- Captions history beyond each person's latest caption.
- Several windows, or windows other users can see.
- Remembering the window's place between sessions.
- Closing or hiding the window.
