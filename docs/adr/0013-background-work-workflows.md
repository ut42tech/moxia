# 0013: Long model jobs run as Workflows; the agent schedules light work itself

- Status: Accepted (image generation implemented, spec 0011; writing memories not yet)
- Date: 2026-11-27
- Builds on: 0007 (AI SDK and AI Gateway), 0010 (Durable Objects and data placement)

## Context

An agent does two kinds of model work:

- **Quick calls** (a summary, an answer, deciding whether to show something). They take a
  few seconds and should stream.
- **Long jobs** (generating an image, writing memories after a room, ADR 0015). They take
  tens of seconds, can fail half way, and have several steps (call a model, store the
  result, tell the room).

An Agent DO is evicted after about 70 to 140 seconds without activity, and a deploy or
crash stops whatever it is doing. Cloudflare's guidance is to use an agent alone for work
under about 30 seconds and an agent plus a Workflow for longer or multi-step work.

## Decision

- **Long jobs are Workflows** started by the agent, using the Agents SDK's `AgentWorkflow`
  (`agents/workflows`). Each step (`step.do`) is retried on its own and the job resumes
  from the last finished step after an interruption.
  - Image generation: generate through the AI Gateway → store the image in R2 → report
    completion to the agent. The agent then returns an intent ("show this image to its
    user" or "share it with everyone"), and the room records and broadcasts it. The
    Workflow does not write room data; ADR 0010's owners stay the same.
  - While a job runs, the agent can send a progress intent, so clients can show a
    placeholder where the image will appear.
  - Steps return small values (an R2 key, not image bytes). Retry limits are set per step,
    because a retried generation costs money again.
- **Light, agent-centric work uses the Agents SDK's own scheduler**: `schedule()` for
  delayed or periodic work (e.g. checking whether to summarize after a pause) and `queue()`
  for running small tasks one at a time. No other product is needed for these.
- **Quick calls stay inside the agent** and stream through the AI SDK, as in ADR 0007.
- **AI Gateway controls are used, not only routing**: logs, caching of identical requests,
  rate limits, and spend limits (per user and per model). Gateway logs contain
  conversation text, so their retention is set deliberately and documented with the
  deployment. Workers and Durable Objects spend limits are set on the account as well.

## Alternatives

- **Waiting inside the Agent DO** (with `keepAlive`): no extra class, but a deploy or crash
  loses the job and a retry starts from scratch.
- **Queues**: built for moving many messages between Workers in batches. A single agent's
  single job fits a Workflow better, which also gives per-step retries and progress.
- **A separate media service**: isolates heavy work, but there is no load to justify it
  yet (`docs/architecture.md`, Deferred).

## Consequences

- `services/agent` declares Workflow bindings next to its Durable Object.
- Workflows add a second place where an agent's work runs; the agent stays the owner of
  what it decides and returns.
- Local development and tests need the Workflows bindings in workerd (supported by
  Wrangler and the Cloudflare Vite plugin).
