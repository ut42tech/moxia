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
  may need Deepgram's own API through the gateway with a separate key. moxia transcribes a
  conversation between people rather than taking turns with a bot, so turn events are a
  bonus, not the core need. Compare it on recorded room audio.
- Whisper on Workers AI: cheaper, but no streaming, so no live captions and higher latency.
- Transcribing on the headset (Web Speech API): no server cost, but Quest Browser support
  and accuracy are unknown, and it would bypass the shared log and gateway.

## Consequences

- Check the gateway route when `services/room` is built. If it does not work, connect to
  Workers AI's own WebSocket endpoint instead; transcription works the same, but the
  gateway's logs and limits do not cover it.
- Pass product terms (for example "AI", "moxia") as keyterms.
- One stream per participant costs about $0.0092 per participant-minute while microphones
  are on.
- In one physical room every microphone hears every speaker, so streams overlap. How the
  room drops duplicates and assigns speakers is still open (`docs/architecture.md`); the
  per-participant streams, timestamps and Nova-3's diarization are the inputs for it.
