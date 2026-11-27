# 0020: Default models from OpenAI, one per job

- Status: Accepted (defaults to be checked with Japanese room recordings)
- Date: 2026-11-28
- Builds on: 0007 (AI SDK and AI Gateway; model ids are configuration), 0013 (long jobs as
  Workflows)

## Context

ADR 0007 makes the model a configuration value and leaves the provider open. The agent
does three kinds of model work, with different needs:

- **Deciding**: after each utterance, whether to show something, what kind, and to whom.
  It runs most often and sits on the path of every utterance, so it must be fast and cheap.
- **Writing**: summaries and answers. Quality matters more; a few seconds is fine.
- **Images**: generated alongside the conversation (ADR 0013), so a faster model shows its
  result while the topic is still current.

Speech to text (ADR 0009) and embeddings for memory (ADR 0015) are decided separately.

## Decision

- Language and image models come from **OpenAI**, through the AI SDK's OpenAI provider
  (`@ai-sdk/openai`) and AI Gateway (ADR 0007). One provider key covers all three jobs.
- One configuration key per job, with these defaults (OpenAI's model list, 2026-11):

  | Job      | Key            | Default               | Why                                                    |
  | -------- | -------------- | --------------------- | ------------------------------------------------------ |
  | Deciding | `model.decide` | `gpt-6-luna`          | The fastest and cheapest tier; reasoning effort `none` |
  | Writing  | `model.write`  | `gpt-6.2-sol`         | The balanced tier, for summaries and answers           |
  | Images   | `model.image`  | `gpt-image-2.6-flare` | The fast image model                                   |

- The deciding call returns one choice from a fixed set (for example: stay quiet,
  summarize, answer, make an image), with a confidence, as structured output. It is behind
  its own interface, so a model built only for decisions can replace it without touching
  the rest of the agent.

## Alternatives

| Alternative                               | Why not                                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| One model for every job                   | Simpler configuration, but either deciding is slow and costly or writing is weaker                         |
| Quality first (`gpt-6.2-astra`, Sunburst) | Better writing and images, but slower and several times the cost on every call                             |
| Another provider (Anthropic, Google)      | Comparable models; a second provider would add a key and billing for images. Switching stays configuration |
| A decision model (for example Jev)        | Fast calibrated choices fit the deciding job, but API, language support and AI SDK support are unchecked   |

## Consequences

- Model calls depend on one provider. Its outages and price changes affect every job; the
  gateway's logs and limits (ADR 0013) show this per job.
- The defaults are checked on recorded Japanese conversation before they are relied on.
- Changing a default is a configuration change and needs no new ADR. Changing the provider
  or the jobs does.
