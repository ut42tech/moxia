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

## Update 2026-12-05: catalog models through the AI binding, billed by Unified Billing

The agent's language model (spec 0009) is reached through AI Gateway's Unified Billing with
the existing gateway `moxia`: no provider key and no secret, and credits on the Cloudflare
account pay for the model.

- The agent has an AI binding (remote in development, like room's had) and calls catalog
  models through the Agents SDK's AI SDK provider: `createAI({ binding: env.AI, id: 'moxia' })`
  from `agents/models/ai-sdk`, then `streamText({ model: ai('<provider>/<model>'), ... })`.
- The gateway needs authentication on (otherwise error 2049) and credits loaded. ADR 0009's
  last update recorded both in place: a plain call through `moxia` was billed to the credits
  on the Workers Free plan.
- The model id is configuration (ADR 0020), in the catalog's spelling.
- Streaming through the binding works (checked 2026-12-05 from a local dev server, binding
  remote): `streamText` with `openai/gpt-6.2-sol` (the catalog's spelling) through
  `createAI({ binding: env.AI, id: 'moxia' })` delivered a reply of 59 text chunks one by
  one, the first about 3.9 s after the call. The call appears in the gateway `moxia`'s logs
  (model `openai/gpt-6.2-sol`, status 200, authenticated, billed wholesale to the credits).
