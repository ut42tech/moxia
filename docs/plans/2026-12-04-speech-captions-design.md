# Speech captions and the room log (spec 0005): design

- Date: 2026-12-04
- Status: Draft (design, before the implementation plan)
- Related: spec 0005, spec 0001, spec 0002, ADR 0009, 0010, 0014, 0024, 0025,
  `docs/architecture.md`

## Intent

Rooms, sign-in and the shared space work on headsets. Next in dependency order is turning
speech into text: agents, summaries and the room's title all read the conversation, and
there is no conversation in the system yet. This feature adds the room log of utterances
and live captions above the speaker. Captions also make speech recognition easy to check
on headsets (accuracy, delay).

## Goals

- Spec 0005's behavior 1–6, checkable on two Quest headsets in one session.
- Checked without a headset: the room's speech rules (Workers tests with a fake
  transcriber), the client's voice gate and caption timing (unit tests), and one end-to-end
  test where a desktop browser's fake microphone plays recorded Japanese speech through the
  real model.
- Every step ends with `pnpm check && pnpm test && pnpm e2e` passing.

## Non-goals

- Speaker separation beyond the loudness threshold (see Approaches).
- A log viewer, export, or caption history; agents reading the log.
- Keeping audio anywhere.

## Anti-goals

- Captions that cover the other person's face or stay up: they sit above the head and go
  away after about five seconds.
- A slow model or a dropped transcription stream disturbing the rest of the room (poses,
  the shared object). Speech failing must degrade to "no captions", never to a broken room.

## Constraints

- ADR 0009: `@cf/deepgram/nova-3`, `language=ja`, one stream per participant, opened by the
  Room DO; clients never talk to the model. Model id and parameters are service
  configuration.
- ADR 0014: audio goes over the existing room WebSocket as binary frames, 16 kHz mono
  linear16 PCM in short chunks, encoded in an AudioWorklet.
- ADR 0024: `room` is the only writer of `moxia-room`; utterances are a new table there.
- Architecture rule 3: the room owns the room log.
- The repo is public: no recorded speech of real people in fixtures. The e2e fixture is
  synthesized (macOS `say`).

## Approaches

Two choices were made with the user.

**Who is speaking.** In one physical room every headset microphone hears everyone.

- A. Each headset sends only its wearer's voice, cut out by a loudness threshold after the
  browser's noise suppression. The speaker is the headset's user. **Chosen.** The user's
  reason: a recording test would not settle it, because results change with the room and
  the people; a threshold is simple and can be tuned later.
- B. Every headset sends everything, and the room drops duplicates (same time, similar
  text, keep the loudest). Better attribution, but N× transcription and a much more
  complex room.
- C. Measure leakage with recordings first, then choose. Rejected for the reason under A.

**How the gate meets the stream.**

- A. Send only the voiced segments (with a short pre-roll and hang-over); at the end of a
  segment the client says so, and the room asks the model to finalize. The stream stays
  open while the microphone is on, kept alive during silence. **Chosen**: the threshold
  already marks where speech starts and ends, so it doubles as the utterance boundary;
  only voiced audio is billed and sent.
- B. Send audio all the time and zero it below the threshold; let the model's endpointing
  split utterances. Simplest, but billed and sent for every minute the microphone is on.
- C. Open a stream per segment and close it after. Opening takes a few hundred
  milliseconds, so the start of each utterance would be lost or need buffering.

**Where captions show.** Chosen with the user: above the speaker's head for everyone
else, and on the speaker's own left-hand panel (they cannot see above their own head).
The final text stays about five seconds. Alternatives were showing nothing (log only) and
a list of recent utterances on the hand panel; the user picked captions above heads, which
the earlier prototype also had and which is the easiest to check.

## Design

### Protocol (`packages/protocol`, `PROTOCOL_VERSION` 3)

Client to room:

- `{ type: 'mic', on: boolean }`: the microphone is on or off. On opens this
  connection's transcription stream; off closes it (after finalizing what is pending).
- Binary frames: 16 kHz mono little-endian Int16 PCM, only during a voiced segment. A frame
  is at most 200 ms (6400 bytes); larger frames, or frames while the microphone is off,
  close the socket with 1008 like other invalid messages.
- `{ type: 'speech-end' }`: the current voiced segment ended.

Room to clients:

- `{ type: 'caption', connectionId, utteranceId, text, final: boolean }`, sent to everyone
  in the room including the speaker. `text` is the whole utterance so far (earlier final
  pieces plus the current interim). `final: true` is sent once per utterance.

Captions name the connection, like `head`, so clients find the speaker's head and name in
`participants`.

### Room (`services/room`)

- `Room` keeps an in-memory map from connection id to a `SpeechStream` (the participant's
  speech stream in `architecture.md`). Nothing about it is stored in DO storage: if the
  object is evicted, the next binary frame or `mic` message opens a new stream, and at
  most the audio in flight is lost.
- `SpeechStream` owns one transcription connection, built through a small `Transcriber`
  interface (open, send audio, finalize, keep alive, close; events for interim and final
  results). The real one calls `env.AI.run('@cf/deepgram/nova-3', params, { websocket:
  true })` and uses the returned socket. Tests inject a fake. Model id and parameters
  (`language=ja`, `interim_results`, `endpointing`, `keyterm` for "moxia" and "AI") live
  in one config object in `room`.
- Utterance rules (pure, unit tested):
  - an utterance starts at the first audio frame after the previous one ended, and gets a
    new id then;
  - model results marked final are appended; each interim result produces a caption of
    "finals so far + interim";
  - the utterance ends on the model's `speech_final`, or on the reply to `Finalize` after
    `speech-end`; empty text is dropped;
  - on end: one `caption` with `final: true` to everyone, and one row in D1.
- Keep-alive: while the microphone is on and no audio has been sent for 5 s, send the
  model's `KeepAlive` message (the stream closes after about 10 s without either).
- Leaving (close, error) and `mic` off finalize and close the stream; whatever final text
  arrives before the close is still written.
- A failing stream (open refused, socket error) is logged, the stream is dropped, and the
  next frame tries again, at most once per few seconds. The rest of the room is untouched.
- Timing: the room stamps `started_at` when the first frame of the utterance arrives and
  `ended_at` when the utterance ends (room clock, Unix ms). The model's own offsets are not
  used, because the stream has gaps where the gate was closed.
- D1 migration `0002_utterances.sql`:

  ```sql
  CREATE TABLE utterances (
    id TEXT PRIMARY KEY NOT NULL,
    room_id TEXT NOT NULL REFERENCES rooms (id),
    user_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    text TEXT NOT NULL
  );
  CREATE INDEX utterances_room_started ON utterances (room_id, started_at);
  ```

  Written by a small `RoomLog` class next to `RoomRecord`. A failed write is logged; the
  caption is still sent.

### AI binding and AI Gateway

- `room`'s `cloudflare.config.ts` gets an AI binding. In development it must reach the
  real model (Workers AI has no local model), so local runs and e2e use the user's
  Cloudflare login and cost a little.
- ADR 0009 wants the stream through AI Gateway. Try the binding's gateway option with the
  WebSocket call first; if it is refused or not supported for WebSockets, call Workers AI
  directly, as ADR 0009's consequences allow, and record the outcome in ADR 0009.
- The binding's WebSocket mode (`{ websocket: true }`) is documented but untried here,
  also under `pnpm dev` where the binding is proxied. If it does not work, use the path
  ADR 0009 verified: `fetch` Workers AI's WebSocket endpoint with
  `Upgrade: websocket` and an API token in a new room secret (`.dev.vars` locally,
  `cf deploy --secrets-file` / `cf workers secrets update` in production). Only the real
  `Transcriber` differs; the rest of the design is the same.

### Client (`apps/mr-web`)

- `src/speech/` (Web Audio, no DOM elements, no IWSDK):
  - `Microphone`: `getUserMedia({ audio: { echoCancellation, noiseSuppression,
    autoGainControl, channelCount: 1 } })`, an `AudioContext` and an AudioWorklet that
    downsamples to 16 kHz Int16 and posts 20 ms frames with their level (RMS, dBFS).
    States: `off`, `on`, `unavailable`.
  - `VoiceGate` (pure, unit tested): opens when the level is above the threshold, keeps
    the last 300 ms as pre-roll and sends it on opening, stays open 600 ms after the level
    falls, then emits `speech-end`. It batches frames into 100 ms chunks. The threshold
    (dBFS) and the two durations are one exported settings object, the single place to
    tune.
- `src/room/`: `RoomConnection` sends `mic`, binary frames and `speech-end`, and exposes
  captions; a `Captions` store (pure, unit tested) keeps the latest caption per connection
  and removes a final one after 5 s or when the next utterance from that connection
  starts.
- `src/scene/`:
  - captions above remote heads: a small UIKit panel per remote head, about 25 cm above
    it, turned toward the viewer, showing the speaker's name and text; hidden when there
    is no caption;
  - the status panel gets a microphone line (on / off / unavailable), an on/off button, a
    level bar with the threshold mark, and the user's own caption.
- Mixed reality is entered from Quest Browser's own button (`xr.offer: "always"`,
  `offerSession`), so no app click runs at entry and `sessionstart` is not a user
  activation. So: on `sessionstart` the client tries to start the microphone. If the
  permission is refused or missing, the state is `unavailable`. If the `AudioContext`
  stays suspended (no activation) or the prompt cannot show in the session, the state is
  `off` and the panel says to press the button; pressing it (an XR select) is the gesture
  that starts it. Exiting mixed reality stops the microphone and sends `mic` off.

### Tests

- protocol: the new messages; binary frames are not parsed by `parseClientMessage`.
- room (Workers tests, fake transcriber): frames before hello or while the mic is off
  close the socket; oversized frames close it; frames reach the transcriber; interim and
  final results become captions for everyone; `speech-end` finalizes; an utterance is
  written once with the right times; empty finals are dropped; leaving closes the stream;
  a transcriber failure leaves poses and the shared object working.
- mr-web unit tests: `VoiceGate` (threshold, pre-roll, hang-over, chunking), `Captions`
  (timeout, replacement), status text for the microphone states.
- e2e: Chromium with `--use-fake-device-for-media-stream` and
  `--use-file-for-fake-audio-capture=<fixture.wav>` for one user; the other user's page
  sees a caption containing an expected word, and the log has the row. The fixture is a
  short synthesized Japanese sentence, committed. This test calls the real model, locally
  through the dev server.

## Decided by the user

- Gate approach A (send only the wearer's voice, threshold tunable later).
- Segments only, stream kept open with keep-alive (approach A for the stream).
- Captions above the speaker's head for others, own caption on the left-hand panel, final
  text for about five seconds; no log viewer now.
- The microphone turns on when entering mixed reality if the browser allows it there;
  otherwise the left-hand panel's button turns it on.

## Calls made while writing (check these)

- The level meter with the threshold mark on the left-hand panel, for tuning on headsets.
- A token-based fallback if the binding's WebSocket mode fails (above).
- The microphone-on flag lives in the socket attachment, so a room that was evicted does
  not close a client for frames it did not expect.
- Frames that arrive while a stream is opening are buffered and sent once it is open.
- An utterance whose final text is empty clears the caption.
- The speech e2e runs only locally (it needs the real model and a fake microphone), like
  the shared-space XR tests; it reads the log row from the local D1 state, and only one
  of the two browser contexts gets the microphone.
- Workers tests override the AI binding with a fake, so CI needs no Cloudflare login.

## Left to the builder

- Exact threshold default (start around −45 dBFS and adjust on the e2e fixture and on
  headsets), panel layout and caption styling.
- Whether the AI Gateway route works for the WebSocket call (fallback decided above).
- How `getUserMedia`'s constraints behave in Quest Browser (check on the headset).
- Steps of the implementation plan; suggested: 1) protocol, room and D1 with a fake
  transcriber, 2) the real transcriber and AI binding, 3) microphone and gate in mr-web, 4) captions and panel, 5) e2e, deploy and headset check.

## Changes during implementation (2026-12-04)

- The transcriber is `WorkersAINova3STT` from the Agents SDK (`agents/voice`), used directly
  in the Room DO; it assembles final pieces into utterances, so there is no hand-written
  Deepgram client or utterance assembler. Its session has no `Finalize`/`KeepAlive`, so the
  room feeds 500 ms of silence on `speech-end` and 100 ms after 5 s without audio; if no
  utterance arrives 3 s after `speech-end`, the last interim text becomes final.
- Keyterms are not passed (Workers AI closes the stream with them) and the gateway is not on
  the route (the SDK session takes no gateway option); both recorded in ADR 0009.
- The AI binding is remote in development (`pnpm dev` needs `CLOUDFLARE_ACCOUNT_ID`); room's
  Workers tests set `remoteBindings: false`.
- The e2e test reads the local D1 file with `node:sqlite` (`cf` has no local query) and
  launches Chromium with `--autoplay-policy=no-user-gesture-required`, because the emulator
  enters mixed reality without a click.
