# 0009: Speech to text: Deepgram Nova-3 on Workers AI, streamed from the room

- Status: Accepted
- Date: 2026-11-27

## Context

The room turns what people say into utterances in its log (`docs/architecture.md`). This
needs streaming transcription of Japanese speech, with interim results for live captions
and a clear end of each utterance. ADR 0007 routes model calls through Cloudflare AI
Gateway and names Workers AI's Deepgram models (nova-3, flux) as the first candidates.

What the providers document (read 2026-11-27):

- Deepgram Nova-3 is Deepgram's general-purpose speech model. It lists Japanese (`ja`) as
  a monolingual language and also covers it in `multi`. It streams over WebSocket with
  interim results, endpointing, utterance-end events, diarization and keyterm prompting.
- Deepgram Flux is built for voice agents: it detects the end of a speaker's turn (about
  260 ms) and emits turn events. Only `flux-general-multi` covers Japanese.
- Workers AI hosts both. Its nova-3 page documents a `language` parameter, linear16 and
  other encodings, `diarize`, `interim_results` and `endpointing`; WebSocket use costs
  $0.0092 per audio minute. Its flux page documents no language parameter and only linear16.
- AI Gateway's realtime WebSockets API proxies Workers AI's Deepgram models
  (`.../workers-ai?model=@cf/deepgram/nova-3&encoding=linear16&sample_rate=16000&...`).
  Its example is a Node client; a Worker opening the same socket is not shown.
- Workers AI's Whisper models take whole audio files; they do not stream.

## Decision

- Transcribe with `@cf/deepgram/nova-3`, `language=ja`, through AI Gateway's realtime
  WebSocket.
- The Room Durable Object opens one transcription stream per participant whose microphone
  is on, and forwards that participant's audio to it. Clients never talk to the model.
- Clients send audio over their existing room WebSocket as binary frames: 16 kHz mono
  linear16 PCM, in short chunks.
- Interim results are relayed to clients as live captions. A final result closed by
  endpointing or an utterance-end event becomes one utterance in the room log, with the
  participant whose stream it came from.
- The model id and its parameters are service configuration (ADR 0007), so Flux or another
  provider can be tried without changing the protocol.

## Verification

Checked on 2026-11-27 with 13 seconds of synthesized Japanese speech (macOS `say`, 16 kHz
mono linear16, sent in 100 ms chunks at real-time pace):

- Workers AI's WebSocket endpoint for `@cf/deepgram/nova-3` with `language=ja`,
  `interim_results=true` and `endpointing=300` returned interim results about once a
  second and three final results, one per sentence, the last with `speech_final`. The text
  was correct except that "AI" came out as "アイ" (a case for keyterm prompting).
- A Durable Object under `vp dev` (local workerd) opened that WebSocket with
  `fetch(url, { headers: { Upgrade: 'websocket', Authorization: ... } })`, forwarded a
  client's binary frames to it and relayed the transcripts back. Binary frames from the
  client arrive as `Blob` and have to be converted to `ArrayBuffer` before forwarding.
  `Finalize` and `CloseStream` text messages are passed through and close the stream
  cleanly.
- Not yet checked: the same stream through AI Gateway's `workers-ai` realtime endpoint. It
  needs an AI Gateway authentication token (`cf-aig-authorization`); a Wrangler login token
  is rejected with 401.

## Alternatives

- Deepgram Flux (`flux-general-multi`): turn detection could tell agents when someone has
  finished speaking, but Workers AI does not document a language option for it, so Japanese
  may need Deepgram's own API through the gateway with a separate key. Moxia transcribes a
  conversation between people rather than taking turns with a bot, so turn events are a
  bonus, not the core need. Compare it on recorded room audio.
- Whisper on Workers AI: cheaper, but no streaming, so no live captions and higher latency.
- Transcribing on the headset (Web Speech API): no server cost, but Quest Browser support
  and accuracy are unknown, and it would bypass the shared log and gateway.

## Consequences

- Check the gateway route when `services/room` is built. If it does not work, connect to
  Workers AI's own WebSocket endpoint instead; transcription works the same, but the
  gateway's logs and limits do not cover it.
- Pass product terms (for example "AI", "Moxia") as keyterms.
- One stream per participant costs about $0.0092 per participant-minute while microphones
  are on.
- In one physical room every microphone hears every speaker, so streams overlap. How the
  room drops duplicates and assigns speakers is still open (`docs/architecture.md`); the
  per-participant streams, timestamps and Nova-3's diarization are the inputs for it.

## Update 2026-12-04: built in `services/room` (spec 0005)

- The room opens its streams through the Workers AI binding (`env.AI.run(model, params,
  { websocket: true })`), using `WorkersAINova3STT` from the Agents SDK (`agents/voice`)
  directly inside the Room Durable Object, without the SDK's `Agent` class. No API token
  is needed. In development the binding is remote, so `pnpm dev` needs the Cloudflare login (the
  account comes from `cloudflare-account.ts`).
- Checked with a synthesized Japanese sentence through the binding: interim results about
  1.5 s after speech started, the final result about 0.4 s after it ended. "Moxia" was
  heard as 「目社」.
- Keyterms are not passed: with `keyterm` (as an array or a string) Workers AI closed the
  stream at once. Product terms are therefore not boosted; revisit if Workers AI documents
  the parameter, or if Deepgram's own API is used through the gateway.
- AI Gateway is not on this route yet: the SDK's session does not take a gateway option.
  The gateway's logs and limits do not cover speech until that is added (a hand-written
  session or a change upstream).
- The SDK's session has no `Finalize` or `KeepAlive`; the room feeds 500 ms of silence when
  a client's voiced segment ends (the model's 300 ms endpointing closes the utterance) and
  100 ms of silence after 5 s without audio.
- Duplicate speakers are handled for now by each headset sending only its wearer's voice
  above a loudness threshold (spec 0005).

## Update 2026-12-04: through AI Gateway, paid from prepaid credits

- Speech stopped in production when the account used up Workers AI's daily free
  allocation (10,000 neurons, about 12 audio minutes of Nova-3 over WebSocket): the model
  answered every new stream with error 4006, so the room opened no sessions until 00:00 UTC.
- The streams now go through the AI Gateway `moxia` (`SPEECH.gateway` in
  `services/room/src/speech-config.ts`): the room wraps the binding so every `ai.run` call
  gets `{ gateway: { id } }`, which the SDK's session cannot take itself. This closes the
  gap noted above, so the gateway's logs and limits cover speech.
- The gateway's Workers AI billing is set to Unified billing, so usage past the free
  allocation is paid from the account's prepaid AI Gateway credits at the same rates. This
  avoids the Workers Paid plan for now. Set a spend limit on the gateway.
- The gateway is created in the dashboard (AI > AI Gateway, named `moxia`) on the account
  that owns moxia.dev; development uses the same gateway through the remote binding.
- Not yet checked: that a stream through the gateway past the free allocation is billed to
  the credits instead of failing with 4006.
