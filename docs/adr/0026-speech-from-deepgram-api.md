# 0026: Speech to text from Deepgram's own API

- Status: Accepted
- Date: 2026-12-04

## Context

ADR 0009 streams each open microphone to Deepgram Nova-3 through the Workers AI binding.
On the Workers Free plan that route stops after 10,000 neurons a day (about 12 audio
minutes), and nothing on Cloudflare's side lifts it without the Workers Paid plan: prepaid
AI Gateway credits do not apply to WebSocket calls (ADR 0009, update of 2026-12-04).
Captions have to appear while people speak (spec 0005), so a once-per-recording model is not
a substitute.

What the options cost and need (read 2026-12-04):

- Workers Paid: $5 a month, then $0.0092 per audio minute for Nova-3 over WebSocket. No code
  change.
- Deepgram's own API: Nova-3 streaming at $0.0048 per minute (monolingual, promotional
  price; $0.0077 listed), billed to a Deepgram project. New accounts get $200 of credit that
  does not expire (over 700 hours of Nova-3). `mip_opt_out=true` keeps a request out of
  Deepgram's model improvement program; data from such requests is kept only as long as
  processing needs. Keyterm prompting works there and costs $0.0013 per minute extra.
- Soniox (`stt-rt-v6`): $0.12 an hour, context terms, a finalize message and processing in
  Japan, but no streaming support in the Agents SDK or the AI SDK, so a hand-written client.
- Vercel AI Gateway: streaming transcription through the AI SDK's experimental
  `streamTranscribe`, with models other than Nova-3 or Soniox; running it inside a Durable
  Object is unverified.

## Decision

- The room opens each speech stream on Deepgram's live endpoint
  (`wss://api.deepgram.com/v1/listen`, model `nova-3`, `language=ja`) with a Deepgram API key
  in the room's secret `DEEPGRAM_API_KEY`. Every stream sets `mip_opt_out=true`.
- The Agents SDK's Nova-3 session is kept. It gets an `ai.run` stand-in (`deepgramLive` in
  `services/room/src/speech-config.ts`) that turns the session's parameters, which Workers
  AI forwards to Deepgram unchanged, into the listen query and returns the upgraded
  response. `SpeechStream` and the room do not change.
- The room no longer has an AI binding.

## Verification

Checked on 2026-12-04 with `e2e/fixtures/speech-ja.wav` streamed at real-time pace to the
live endpoint with the session's parameters: the socket opened in about 0.5 s, interim
results started about 1.6 s in, and one final result with `speech_final` came back. Adding
`keyterm=Moxia` kept the stream open (Workers AI closed it), but this sentence still came
out as 「目者」.

## Alternatives

- Workers Paid: the smallest change, but a monthly charge for one route, and speech still
  bypasses the gateway.
- Soniox: cheaper per hour and closer to what the room needs (terms, finalize, Japan region);
  revisit when the Deepgram credit runs low or if Nova-3's Japanese falls short.
- A model called once per utterance through AI Gateway credits: no captions while speaking.

## Consequences

- One more secret: `DEEPGRAM_API_KEY` on the `moxia-room` Worker in production, and in
  `services/room/.dev.vars` for development (room runs inside api's dev server). Development
  no longer needs the Cloudflare login for speech.
- Speech does not go through AI Gateway (ADR 0007); its usage and cost are in the Deepgram
  console.
- `deepgramLive` relies on the SDK's session passing Deepgram's own parameter names; its
  tests pin the query it builds.
- Keyterms are now possible; whether "Moxia" needs another spelling to be heard is open.

## Update 2026-12-05: where the development key goes

`services/room/.dev.vars` is never read. room and agent run inside api's dev server, and the
Cloudflare Vite plugin reads `.dev.vars` only from that server's directory, so the development
key goes in `services/api/.dev.vars`. With the key only in room's file, every speech stream was
refused with 401.
