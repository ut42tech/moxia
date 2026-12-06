# 0014: Realtime over one WebSocket to the room; Cloudflare Realtime when people are remote

- Status: Accepted (the WebSocket to the Room DO is implemented, spec 0002; Cloudflare
  Realtime for remote people is not)
- Date: 2026-11-27
- Builds on: 0004 (Cloudflare), 0009 (speech to text), 0010 (Durable Objects)

## Context

In the first app, everyone is in the same physical room. People hear each other directly
and see each other through passthrough, so Moxia does not carry voice or video between
them. What does have to move in real time:

- head and hand poses, and edits to shared objects, between headsets;
- each headset's microphone, one way, to the room for speech to text (ADR 0009). At 16 kHz
  mono PCM this is about 32 KB/s per headset;
- captions, intents and room state from the room to clients.

Other people's poses are not used to draw avatars (the people are physically there). They
are used to grab and move shared objects and to place content near a speaker, so 20 to
30 updates per second with interpolation are enough.

Media products built for calls (LiveKit, Cloudflare RealtimeKit) solve voice and video
between participants, which this app does not need.

## Decision

- Each client opens **one WebSocket to its Room DO** (through `api`, ADR 0012), accepted
  with the Durable Objects WebSocket Hibernation API.
  - Messages are the Zod-defined protocol (ADR 0008); microphone audio is sent as binary
    frames on the same connection.
  - Clients send poses at a fixed rate (20 to 30 Hz) and interpolate others' poses.
- Moxia relays **no voice or video between users** in co-located rooms.
- **When a client is remote** (e.g. a future `vr-web`), voice and video between people use
  **Cloudflare Realtime**: RealtimeKit for ready-made calls, or Realtime SFU for control
  over tracks. The SFU's WebSocket adapter streams participants' audio as PCM to a
  WebSocket endpoint such as the Room DO, so the speech-to-text path stays the same.
- If poses ever need lower latency than TCP gives, they can move to Realtime SFU
  DataChannels, which support unordered and partially reliable delivery.

## Alternatives

- **LiveKit (cloud or self-hosted)**: mature WebRTC rooms with data channels, but a second
  realtime platform and server to run, for voice relay this app does not need.
- **Cloudflare Realtime SFU from the start**: lower-latency unreliable channels for poses,
  but WebRTC signaling, session management and a second connection per client, before
  any measurement shows the WebSocket is too slow.
- **Peer-to-peer WebRTC between headsets**: no server hop, but the room would no longer be
  the single place that orders edits and decides who holds an object (ADR 0010).

## Consequences

- WebSocket runs over TCP: a lost packet delays the messages behind it. At lab scale and
  20 to 30 Hz this is expected to be acceptable; latency from speech to caption and from
  edit to remote update should be measured once the room exists.
- A room is awake for the whole session (poses arrive continuously, and the room holds
  outgoing speech-to-text streams), so its duration is billed for that time.
- The client encodes microphone audio in an AudioWorklet before sending.
