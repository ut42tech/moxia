# Speech captions and the room log (spec 0005) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each headset sends its wearer's voiced audio to the room. The room transcribes it
with Deepgram Nova-3, sends live captions to everyone, and writes final utterances to D1.

**Architecture:** protocol v3 adds `mic`, `speech-end`, binary PCM frames and `caption`.
In `services/room`, a `SpeechStream` per connection wraps a `Transcriber`, which is fake
in tests and Workers AI in production. A pure `Utterance` class assembles the results, and
a `RoomLog` writes the `utterances` table. In `apps/mr-web`, `src/speech/` holds the
microphone (an AudioWorklet) and a pure `VoiceGate`. `RoomLink` keeps the captions, and
scene systems draw them above heads and on the left-hand panel.

**Tech Stack:** TypeScript, Zod 4, Cloudflare Durable Objects + D1 + Workers AI binding,
`@cloudflare/vitest-plugin`, IWSDK/UIKit, Web Audio AudioWorklet, Playwright.

**Spec:** `docs/specs/0005-speech-captions.md`, design
`docs/plans/2026-12-04-speech-captions-design.md` (read both).

## Global Constraints

- Model `@cf/deepgram/nova-3`, `language=ja`, interim results on, keyterms `moxia` and `AI`;
  model id and parameters in one config object in `services/room` (ADR 0009).
- Audio: 16 kHz mono little-endian Int16 PCM; one binary frame ≤ 200 ms = 6400 bytes;
  client chunks of 100 ms (3200 bytes).
- `PROTOCOL_VERSION` becomes 3.
- Gate defaults in one exported object: threshold −45 dBFS, pre-roll 300 ms, hang-over
  600 ms.
- Keep-alive after 5 s without audio while the mic is on; caption final text shown 5 s.
- Only `room` writes `moxia-room` (ADR 0024). Audio is never stored.
- Public repo: no real people's recordings; the e2e fixture is synthesized (`say`).
- Each task ends with `pnpm check && pnpm test` passing; tasks 7 to 9 also run `pnpm e2e`
  (local dev server running, XR exited in the managed browser).
- Commit after each task with the session's attribution lines; no push until the PR.

## Review Focus

1. The Room DO is evicted mid-session: the next binary frame from a mic-on connection
   must reopen a stream, not close the socket (the mic flag lives in the attachment).
   Test in Task 4.
2. A speaker leaves, or turns the mic off, mid-utterance: what was already recognised is
   finalized and written once. Tests in Task 4.
3. The transcriber cannot open (quota, network): poses and the shared object keep working,
   and reopening is throttled (at most once per 3 s). Test in Task 4.
4. The user exits mixed reality while speaking: the client sends `speech-end` and then
   `mic` off, and the room writes the utterance. Test in Task 7 (`MicController`).
5. Two connections of one user (two tabs) speak: captions are keyed by connection, so
   they never overwrite each other. Test in Task 7 (`Captions`).

---

### Task 1: Protocol v3

**Files:**

- Modify: `packages/protocol/src/messages.ts`, `packages/protocol/src/messages.test.ts`
- Modify: every test or fixture that asserts `protocol: 2` (`rg "protocol: 2"`)

**Interfaces:**

- Produces: `PROTOCOL_VERSION = 3`; client messages `{ type: 'mic', on: boolean }` and
  `{ type: 'speech-end' }`; server message `{ type: 'caption', connectionId: string,
  utteranceId: string, text: string, final: boolean }` (text max 2000 chars); types
  `CaptionMessage`; constants `AUDIO_SAMPLE_RATE = 16000`, `MAX_AUDIO_FRAME_BYTES = 6400`.

- [ ] **Step 1: Tests** in `messages.test.ts`: `mic` on/off and `speech-end` parse;
      `{ type: 'mic' }` without `on` is null; `caption` round-trips through
      `encodeServerMessage`/`parseServerMessage`; a caption with 2001 characters is rejected;
      `PROTOCOL_VERSION` is 3.
- [ ] **Step 2:** `pnpm --filter @moxia/protocol test`. Expected: FAIL.
- [ ] **Step 3:** Add the schemas and constants with doc comments (in the file's existing
      style), and bump the version.
- [ ] **Step 4:** `pnpm check && pnpm test`. Fix other packages' `protocol: 2` fixtures.
      Expected: PASS.
- [ ] **Step 5: Commit** `feat(protocol): v3 with microphone, speech end and captions`

### Task 2: Utterances table and `RoomLog`

**Files:**

- Create: `services/room/migrations/0002_utterances.sql` (the SQL in the design doc,
  with the same header-comment style as `0001_rooms.sql`)
- Create: `services/room/src/room-log.ts`, `services/room/src/room-log.test.ts`

**Interfaces:**

- Produces: `type UtteranceRow = { id: string; roomId: string; userId: string; startedAt:
  number; endedAt: number; text: string }`;
  `class RoomLog { constructor(db: D1Database); add(row: UtteranceRow): Promise<void> }`.

- [ ] **Step 1: Test** `add writes one row`: after `add(row)`, `SELECT * FROM utterances
  WHERE id = ?` matches `{ room_id, user_id, started_at, ended_at, text }`.
- [ ] **Step 2:** `pnpm --filter @moxia/room test`. Expected: FAIL (no table).
- [ ] **Step 3:** Write the migration and `RoomLog`.
- [ ] **Step 4:** `pnpm --filter @moxia/room test`, then
      `pnpm --filter @moxia/room db:migrate:local`. Expected: PASS, migration applied.
- [ ] **Step 5: Commit** `feat(room): utterances table`

### Task 3: `Utterance` assembly (pure)

**Files:**

- Create: `services/room/src/utterance.ts`, `services/room/src/utterance.test.ts`

**Interfaces:**

- Produces:

  ```ts
  type TranscriptResult = {
    text: string;
    isFinal: boolean;
    speechFinal: boolean;
    fromFinalize: boolean;
  };
  class Utterance {
    constructor(id: string, startedAt: number);
    readonly id: string;
    readonly startedAt: number;
    /** Returns the caption text so far, and whether this result ends the utterance. */
    add(result: TranscriptResult): { text: string; ended: boolean };
    /** Final pieces joined. */
    get text(): string;
  }
  ```

- [ ] **Step 1: Tests:**
  - interim `こんに` gives text `こんに`, not ended;
  - final `こんにちは` then interim `今日` gives `こんにちは今日`;
  - `speechFinal: true` ends the utterance; `text` is the joined finals;
  - `fromFinalize: true` ends it;
  - an interim result after a final replaces only the interim part.
    Japanese pieces are joined without spaces. Deepgram's `ja` output may contain spaces
    between words; keep the model's text as is, and only join pieces with `''`.
- [ ] **Step 2:** run, expect FAIL. **Step 3:** implement. **Step 4:** run, expect PASS.
- [ ] **Step 5: Commit** `feat(room): assemble utterances from transcript results`

### Task 4: `SpeechStream` in the room, with a fake transcriber

**Files:**

- Create: `services/room/src/transcriber.ts` (interface only),
  `services/room/src/speech-stream.ts`
- Create: `services/room/test/fake-transcriber.ts`
- Modify: `services/room/src/room.ts`, `services/room/src/room.test.ts`

**Interfaces:**

- Consumes: Task 1 messages, Task 2 `RoomLog`, Task 3 `Utterance`.
- Produces:
  ```ts
  interface Transcriber {
    send(pcm: ArrayBuffer): void;
    finalize(): void;
    keepAlive(): void;
    close(): void;
  }
  type TranscriberEvents = { result(r: TranscriptResult): void; closed(): void };
  type OpenTranscriber = (events: TranscriberEvents) => Promise<Transcriber>;
  class SpeechStream {
    constructor(opts: {
      open: OpenTranscriber;
      now: () => number;
      onCaption(c: { utteranceId: string; text: string; final: boolean }): void;
      onUtterance(u: { id: string; startedAt: number; endedAt: number; text: string }): void;
    });
    audio(pcm: ArrayBuffer): void; // buffers while opening; starts an Utterance on the first frame
    speechEnd(): void; // finalize()
    tick(): void; // keep-alive when 5 s without audio
    close(): Promise<void>; // finalize, wait up to 2 s for the closing final, close
  }
  ```
  `Room` gets `protected openTranscriber: OpenTranscriber` (the real one in Task 5; tests
  replace it with `runInDurableObject`). `Attachment` gains `mic: boolean`.
- Keep-alive timing uses a DO alarm every 5 s while any stream is open (not `setInterval`).

- [ ] **Step 1: Tests** in `room.test.ts`, with `fake-transcriber.ts`, which records
      `send/finalize/close` calls and lets the test push results:
  - a binary frame before `hello`, or while `mic` is off, closes with 1008;
  - a 6401-byte frame closes with 1008;
  - `mic` on, then a frame: the fake gets the bytes;
  - a pushed interim result reaches both sockets as `caption` with `final: false` and the
    speaker's `connectionId`;
  - `speech-end` calls `finalize`; a `fromFinalize` result sends `final: true` and writes
    one `utterances` row with `user_id: 'u1'` and `started_at ≤ ended_at`;
  - an empty final text sends `final: true` with `text: ''` and writes no row;
  - Review Focus 1: clear the room's in-memory streams (`runInDurableObject`) and send a
    frame: a new fake opens and the socket stays open;
  - Review Focus 2: close the speaker's socket (and, separately, send `mic` off) after an
    interim result; the fake's closing final is written once;
  - Review Focus 3: the opener rejects; `head` relay and `grab` still work; a second frame
    within 3 s does not call the opener again.
- [ ] **Step 2:** run `pnpm --filter @moxia/room test`, expect FAIL.
- [ ] **Step 3:** Implement `SpeechStream` and wire it into `Room.handle` (binary data is
      handled before `parseClientMessage`; a `Blob` is converted to `ArrayBuffer`, as found
      in ADR 0009), `left()` and the alarm. A D1 write failure is logged, and the caption is
      still sent.
- [ ] **Step 4:** run, expect PASS; then `pnpm check && pnpm test`.
- [ ] **Step 5: Commit** `feat(room): speech streams send captions and write utterances`

### Task 5: Workers AI transcriber and the AI binding

**Files:**

- Create: `services/room/src/workers-ai-transcriber.ts`,
  `services/room/src/deepgram-result.ts`, `services/room/src/deepgram-result.test.ts`
- Create: `services/room/src/speech-config.ts` (the model id and parameters)
- Modify: `services/room/cloudflare.config.ts` (an `AI` binding, remote in development;
  check what `cf/config` offers for that), `services/room/src/room.ts` (default
  `openTranscriber`)

**Interfaces:**

- Produces: `parseDeepgramResult(data: string): TranscriptResult | null`, which reads
  `channel.alternatives[0].transcript`, `is_final`, `speech_final` and `from_finalize` from
  `type: 'Results'` and returns null for any other type;
  `workersAiTranscriber(env: Env): OpenTranscriber`. The latter calls
  `env.AI.run(SPEECH.model, SPEECH.params, { websocket: true, gateway?: … })`, accepts the
  socket and sends `{"type":"Finalize"}`, `{"type":"KeepAlive"}` and
  `{"type":"CloseStream"}` as text.

- [ ] **Step 0: Library first.** The Agents SDK ships `WorkersAINova3STT` in `agents/voice`.
      Install `agents` in `services/room` and read the class's types. If it can be used from
      a plain Durable Object (without `withVoiceInput`/`Agent`), takes `language: 'ja'`
      (or raw model params) and keyterms, and exposes interim/final results and finalize,
      wrap it as the `OpenTranscriber` and skip the hand-written socket code and
      `parseDeepgramResult` below. Otherwise remove the dependency and continue. Record which
      way in the commit message. Using `withVoiceInput`/`VoiceClient` whole is ruled out:
      they need the `Agent` class and their own WebSocket (ADR 0014), and stream for the
      whole call.
- [ ] **Step 1: Tests** for `parseDeepgramResult`: an interim result, a `speech_final`
      result, a `from_finalize` result, a `Metadata` message (null), and bad JSON (null).
      Use small hand-written JSON objects in Deepgram's documented shape.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5: Live check.** Write a throwaway script in the session scratchpad. It
      connects to the local `pnpm dev` with a test account's ticket and streams the e2e
      fixture (Task 9, Step 1; make the fixture now). Expect captions.
  - If `{ websocket: true }` fails, switch to the design's fallback: `fetch` Workers AI's
    WebSocket URL with `Upgrade: websocket` and a token secret `WORKERS_AI_TOKEN` in
    `services/room/.dev.vars`. Ask the user to put the token in via the clipboard; never
    type it.
  - Try the gateway option. Record which route works in ADR 0009's Consequences
    (dated 2026-12-04, with what was tried).
- [ ] **Step 6: Commit** `feat(room): transcribe with Nova-3 on Workers AI`

### Task 6: `VoiceGate` (pure)

**Files:**

- Create: `apps/mr-web/src/speech/voice-gate.ts`, `apps/mr-web/src/speech/voice-gate.test.ts`

**Interfaces:**

- Produces:

  ```ts
  export const GATE = {
    thresholdDbfs: -45,
    preRollMs: 300,
    hangOverMs: 600,
    chunkMs: 100,
  } as const;
  type GateOutput = { type: 'audio'; pcm: ArrayBuffer } | { type: 'end' };
  class VoiceGate {
    constructor(settings?: typeof GATE, frameMs?: number /* 20 */);
    /** One 20 ms Int16 frame and its level; returns what to send now. */
    push(frame: Int16Array, levelDbfs: number): GateOutput[];
    /** Ends an open segment (mic off, exit XR). */
    flush(): GateOutput[];
    get open(): boolean;
  }
  ```

- [ ] **Step 1: Tests:**
  - quiet frames produce nothing;
  - a loud frame after 20 quiet ones produces 300 ms of pre-roll then audio, in chunks of
    ≤ 3200 bytes;
  - 600 ms of quiet after speech is still sent, then `end`;
  - speech again inside the hang-over continues the same segment (no `end`);
  - `flush()` while open emits the rest and `end`; `flush()` while closed emits nothing.
- [ ] **Step 2–4:** fail, implement, pass. **Step 5: Commit**
      `feat(mr-web): voice gate cuts out the wearer's speech`

### Task 7: Microphone, sending, and captions state

**Files:**

- Create: `apps/mr-web/src/speech/microphone.ts`,
  `apps/mr-web/src/speech/pcm-worklet.ts` (an AudioWorklet that downsamples to 16 kHz,
  converts to Int16 and posts 20 ms frames with their RMS level in dBFS; load it with
  Vite's `?worker&url` or `new URL(…, import.meta.url)`)
- Create: `apps/mr-web/src/speech/mic-controller.ts` (+ test)
- Create: `apps/mr-web/src/room/captions.ts` (+ test)
- Modify: `apps/mr-web/src/room/room-connection.ts` (+ test), `room-link.ts` (+ test),
  `room-status.ts` (+ test)

**Interfaces:**

- Consumes: Task 1 messages, Task 6 `VoiceGate`.
- Produces:
  - `RoomConnection.sendAudio(pcm: ArrayBuffer): void`, which is dropped unless the socket
    is open, and `onCaption(listener: (msg: CaptionMessage) => void): () => void`.
  - `type MicState = 'off' | 'on' | 'unavailable'`.
  - `class Microphone { start(): Promise<'on' | 'off' | 'unavailable'>; stop(): void;
    onFrame(listener: (frame: Int16Array, levelDbfs: number) => void): () => void }`.
    `start` returns `'off'` when the `AudioContext` stays suspended, and `'unavailable'`
    when permission is refused or there is no device.
  - `class MicController { constructor(mic: Pick<Microphone, …>, conn: Pick<RoomConnection,
    'send' | 'sendAudio'>, gate?: VoiceGate); state: MicState; level: number;
    start(): Promise<void>; toggle(): Promise<void>; stop(): void; onChange(l): () => void }`.
    It sends `mic` on/off and pipes gate output as `sendAudio`/`speech-end`.
  - `class Captions { constructor(now: () => number); apply(msg: CaptionMessage): void;
    current(connectionId: string): { text: string; final: boolean } | null }`.
    `RoomLink` owns one and exposes `captionOf(connectionId)`. Final captions expire after
    5000 ms. The next non-final caption from that connection, with a new `utteranceId`,
    replaces it.
  - `StatusInput` gains `mic: MicState | null` and
    `captions: { name: string; text: string }[]`. `statusLines` prints `mic: on|off|unavailable`
    and `caption: <name>: <text>` lines (the e2e reads these).

- [ ] **Step 1: Tests:**
  - `RoomConnection`: `sendAudio` sends a binary frame on an open socket and drops it
    otherwise; a `caption` message reaches `onCaption`.
  - `MicController` with a fake mic:
    - `start` sends `mic` on and state `on`;
    - a fake `'off'` start sends nothing and state `off`;
    - loud frames lead to `sendAudio`;
    - Review Focus 4: `stop()` mid-segment sends the remaining audio, `speech-end`, then
      `mic` off, in that order.
  - `Captions`:
    - a final caption is gone after 5000 ms and present at 4999 ms;
    - Review Focus 5: captions from `c1` and `c2` of the same user are kept separately.
  - `statusLines` prints the mic and caption lines.
- [ ] **Step 2–4:** fail, implement, pass. **Step 5:** `pnpm check && pnpm test`.
- [ ] **Step 6: Commit** `feat(mr-web): microphone, voice sending and captions state`

### Task 8: Captions above heads and the microphone on the panel

**Files:**

- Create: `apps/mr-web/src/scene/caption-view.ts` (a system)
- Modify: `apps/mr-web/public/ui/status.uikitml` (ASCII only, as its comment says: a
  `mic` line, a toggle button, a level bar with a threshold mark, an own-caption text),
  `apps/mr-web/src/scene/status-panel.ts`, `apps/mr-web/src/scene/start-scene.ts`,
  `apps/mr-web/src/scene/status-view.ts`

**Interfaces:**

- Consumes: Task 7 `MicController`, `RoomLink.captionOf`, `Captions`.
- Produces: `CaptionViewSystem`. For each remote head with a current caption, it draws a
  panel about 0.25 m above the head, turned toward the viewer, with the speaker's name
  and text. A final caption looks different from an interim one. It reuses the canvas
  sprite technique of `head-sync.ts`'s `nameLabel`, so it needs no UIKit font for
  Japanese.
  - The own caption on the panel: the UIKit panel is ASCII-only, so draw the own caption
    as a canvas sprite under the panel too, and keep the uikitml ASCII.
  - `start-scene.ts` creates the `MicController`, puts it in `world.globals`, calls
    `start()` on `sessionstart` and `stop()` on `sessionend`.
  - The panel's button calls `toggle()`.
  - Before writing UI, read `apps/mr-web/.claude/skills/iwsdk-ui/SKILL.md` (and
    `iwsdk-debug`).

- [ ] **Step 1:** Implement. Check in the managed browser: run `pnpm dev`, then in
      `apps/mr-web` run `pnpm exec iwsdk xr enter` and `pnpm exec iwsdk browser screenshot`.
      The panel should show `mic` and the bar. If the emulator has no microphone, it shows
      `unavailable`. Exit XR afterwards.
- [ ] **Step 2:** `pnpm check && pnpm test && pnpm e2e`. Expected: existing tests PASS.
- [ ] **Step 3: Commit** `feat(mr-web): captions above heads, microphone on the panel`

### Task 9: End-to-end test, docs, deploy and headset check

**Files:**

- Create: `e2e/fixtures/speech-ja.wav`, made with
  `say -v Kyoko -o x.aiff "moxia の字幕のテストです" && afconvert -f WAVE -d LEI16@16000 -c 1 x.aiff e2e/fixtures/speech-ja.wav`
  (Playwright's fake capture loops the file; leave about 1 s of silence after the words
  so the gate closes).
- Create: `e2e/tests/speech.spec.ts`
- Modify: `e2e/playwright.config.ts`. Add the Chromium launch args
  `--use-fake-device-for-media-stream` and `--use-file-for-fake-audio-capture=<abs path>`
  only for the local target.
- Modify: `docs/specs/0005-speech-captions.md` (tick what passes),
  `docs/architecture.md` (status line, specs list), `AGENTS.md` (the AI binding needs a
  Cloudflare login for `pnpm dev`, and any new secret)

- [ ] **Step 1: Test** `speech.spec.ts` (local only, `test.skip` otherwise):
  - A and B sign in and share a room, and both enter XR.
  - Grant `microphone` to A's context only.
  - Expect B's status to show a `caption:` line containing `字幕` within 15 s.
  - Expect A's status to show `mic: on`, and B's `mic: unavailable` (or `off`).
  - Read the `utterances` row for that room from the local D1 state (via `cf d1 execute`
    against `../api/.cloudflare/state`, or whatever `e2e/src` already uses for state).
- [ ] **Step 2:** `pnpm e2e`. Expected: all PASS. Adjust `GATE.thresholdDbfs` only if the
      fixture does not open the gate; note the value.
- [ ] **Step 3:** Docs as listed. **Commit** `test(e2e): speech captions` and
      `docs: spec 0005 status`.
- [ ] **Step 4:** Open the PR. Apply the remote migration
      (`pnpm --filter @moxia/room db:migrate:remote`) and any new secret before merging,
      because merging deploys room and api. Run `pnpm e2e:prod` after the deploy.
- [ ] **Step 5: Headset check** (by the user, two Quest headsets). Checklist in the PR:
  - mic state after entering;
  - caption above the other's head while they speak, and the final text for 5 s;
  - own caption on the panel;
  - mic off stops captions;
  - log rows (`cf d1 execute moxia-room --command "SELECT … FROM utterances ORDER BY started_at DESC LIMIT 10"`);
  - how much the other's voice passes the gate at normal distance (tune `GATE`);
  - whether the permission prompt shows inside MR (fallback to the button).
