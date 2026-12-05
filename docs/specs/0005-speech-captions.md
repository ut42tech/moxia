# 0005: Speech captions and the room log

- Status: Draft
- Related: ADR 0009 (speech to text), ADR 0014 (one WebSocket to the room), ADR 0024 (room
  database), spec 0001 (shared space), spec 0002 (rooms)

## Goal

What people say in a room becomes text: live captions next to the person speaking, and
utterances in the room's log, which the room keeps for good. The log is what agents will
later read to summarise, answer and draw from the conversation.

## Behavior

1. When a user opens a room, before mixed reality, the page asks for the microphone if the
   browser has no answer yet (Quest Browser cannot show its prompt in mixed reality; it
   leaves the session to show it). Entering mixed reality turns the microphone on when it
   is allowed; it never asks there. If the browser still needs a press, the microphone
   starts off and one press of the window's button turns it on. The user's window (spec 0010,
   which replaced the left-hand panel) shows
   whether the microphone is on, off or unavailable, with a button to turn it on and off,
   and a level meter that shows the voice level against the threshold below.
2. Each headset sends only its wearer's voice: sound below a loudness threshold (other
   people farther away, room noise) is not sent. The threshold is one setting in the
   client, so it can be tuned after trying it in real rooms. The speaker of an utterance is
   the user whose headset sent it.
3. While someone speaks, everyone else in the room sees a caption above that person's head,
   facing them, updated as the words are recognised. The speaker sees their own caption on
   their window's Captions page (spec 0010).
4. When the person stops speaking, the caption shows the final text, then disappears after
   about five seconds or when that person speaks again.
5. Each final utterance is kept in the room's log: who said it, when it started and ended,
   and the text. The log outlives the session (spec 0002). Audio is not kept.
6. With the microphone off or unavailable (permission refused, no microphone, the desktop
   emulator without one), nothing is sent, and everything else in the room works as before.

## Acceptance criteria

- [ ] On two headsets in one room, when one user speaks, the other sees a caption above the
      speaker's head that updates while they speak, and the speaker sees it on their
      window's Captions page.
- [ ] The caption shows the final text after the speaker stops and disappears about five
      seconds later.
- [ ] After a session, the room's log holds each utterance with its speaker, start and end
      time and text, and keeps them after everyone has left.
- [ ] Turning the microphone off stops captions and log entries from that headset; turning
      it on resumes them.
- [ ] With the microphone refused or missing, the room still works and the panel says the
      microphone is unavailable.
- [ ] The microphone prompt shows on the room's 2D page; entering mixed reality never
      leaves the session for a prompt.
- [ ] The loudness threshold is a single setting in the client.
- [ ] Two desktop browsers in one room, one fed recorded Japanese speech as its microphone,
      show the caption on the other's page and write the utterance to the log (end-to-end
      test).

## Out of scope

- Telling speakers apart when one headset's microphone picks up someone else loudly enough
  to pass the threshold (the threshold is the only measure for now).
- Reading or exporting the log in an app (a command or the console later), and a caption
  history view.
- Translation, keyterm editing by users, and other languages than Japanese.
- Keeping audio.
- Agents reacting to utterances (they read the log in a later feature).
