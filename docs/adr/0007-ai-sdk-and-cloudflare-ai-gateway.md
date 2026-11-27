# 0007: Call models through the AI SDK and Cloudflare AI Gateway

- Status: Accepted; models per job and a decision model
  chosen by 0020
- Date: 2026-11-27

## Context

Services call language models (summaries, answers, deciding when to present), image models
and speech-to-text, likely from several providers. Provider choice will change as models
are compared. The backend runs on Cloudflare (ADR 0004).

## Decision

- Write model calls with the Vercel AI SDK, so switching provider or model is configuration.
- Route them through Cloudflare AI Gateway for logs, cost tracking, caching and rate limits
  in the same account as the services.
- First candidate for streaming transcription: Workers AI Deepgram models (nova-3, flux)
  over WebSocket.
- Model ids live in service configuration, not in code paths, so an operator console can
  switch them later.

## Alternatives

- Vercel AI Gateway: one API for text, image and streaming transcription, and existing
  credits, but a second platform next to Cloudflare. Fine for one-off model comparisons.
- Calling provider SDKs directly: no gateway dependency, but every provider switch is a code
  change and there is no shared log.

## Consequences

- Streaming transcription APIs differ per provider and are the part least covered by the
  AI SDK abstraction; changing STT provider is real work.
- Provider keys are stored in Cloudflare (gateway or Worker secrets), never in clients.
