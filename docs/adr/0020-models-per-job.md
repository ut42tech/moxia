# 0020: Models per job: Jev decides, OpenAI thinks and draws, EmbeddingGemma 2 embeds

- Status: Accepted
- Date: 2026-11-28
- Amends: 0007 (adds a decision model and a custom provider in AI Gateway), 0015 (chooses
  the embedding model)
- Builds on: 0013 (long jobs as Workflows)

## Context

ADR 0007 makes models a configuration value and leaves providers open. The agent's model
work splits into jobs with different needs:

- **Deciding**: after each utterance, whether the agent acts, what it does, for whom, and
  which of its methods to call. It runs on every utterance, so it must be fast and cheap,
  and its answer must be one of a known set of values that code can act on.
- **Thinking**: summarizing, organizing, answering. This is where the agent needs language
  ability; a few seconds is fine.
- **Images**: generated alongside the conversation (ADR 0013), so a faster model shows its
  result while the topic is still current.
- **Embeddings**: memories are indexed in Vectorize (ADR 0015). An index's dimensions are
  fixed when it is created.

A general language model can decide too, but it answers in text that has to be parsed and
checked, and it costs and waits as much as any other call. Decision models answer
differently. TypeSafe's Jev (2026-09) returns, for each question, a choice from the options
it is given, a score on a given scale, or a yes/no, with probabilities and a confidence. It
generates no text, so its answer is always one of the given values. Input costs
$0.042 per million tokens and output is free (TypeSafe's model list, 2026-11). It is weak
at numbers, counting, dates and judgments that combine several records, leans toward the
first option, and gets worse with large, irrelevant input (its own documentation).

Speech to text is decided separately (ADR 0009).

## Decision

- The agent works in two steps:
  1. **Decide** with Jev. After each utterance, one request asks several questions about
     the same short state (the recent utterances and the room's state): whether to act,
     which action, for whom (the speaker or everyone), and which method to call. Each answer
     comes back with probabilities.
  2. **Think** with a language model, only when the decision says to act with enough
     confidence. The language model writes the content and the method's arguments as
     structured output checked against Zod schemas.
- The thresholds on Jev's confidence are configuration, per question.
- One configuration key per job, with these defaults:

  | Job       | Key            | Default                       | Provider   |
  | --------- | -------------- | ----------------------------- | ---------- |
  | Deciding  | `model.decide` | `jev-1.14.0`                  | TypeSafe   |
  | Thinking  | `model.think`  | `gpt-6.2-sol`                 | OpenAI     |
  | Images    | `model.image`  | `gpt-image-2.6-flare`         | OpenAI     |
  | Embedding | `model.embed`  | `@cf/google/embeddinggemma-2` | Workers AI |

- Every call goes through AI Gateway (ADR 0007): OpenAI as a supported provider, Jev as a
  custom provider with its key stored in the gateway, Workers AI through the AI binding.
- The deciding step is behind its own interface. If Jev fails or is unavailable, the same
  questions go to `gpt-6-luna` (reasoning effort `none`) as structured output, so the agent
  keeps working with slower, costlier decisions.
- Options are passed in a fixed, neutral order, and "do nothing" is always one of them.
- Embeddings use EmbeddingGemma 2 at its full 768 dimensions. The Vectorize index is created
  with 768 dimensions and cosine distance.

## Alternatives

| Alternative                               | Why not                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| A language model decides (`gpt-6-luna`)   | One provider fewer, but every utterance costs a text generation, and its answer must be parsed and validated |
| One language model for every job          | Simplest configuration, but decisions would be slow and costly, or thinking would be weaker                  |
| Quality first (`gpt-6.2-astra`, Sunburst) | Better writing and images, but slower and several times the cost on every call                               |
| Another language model provider           | Comparable models; a second provider would add a key and billing for images. Switching stays configuration   |
| PLaMo Embedding 1B (Japanese only)        | Built for Japanese, but ten times the price and text only                                                    |
| Qwen3 Embedding 0.6B                      | Multilingual with 1024 dimensions, but costs more than EmbeddingGemma 2 and is text only                     |
| OpenAI `text-embedding-3-small`           | Same provider as the language models, but memory text would leave Cloudflare, and it costs more              |

## Consequences

- Deciding is cheap and fast enough to run on every utterance, and its answers need no
  parsing. Jev's probabilities make the agent's choices and their confidence visible in
  logs.
- Two external providers (TypeSafe, OpenAI) receive conversation text. Jev's documentation
  says it is not trained on customer requests; its retention period is not stated.
- Jev is not in the AI SDK. The agent calls it over HTTP through the gateway, with its own
  small client.
- EmbeddingGemma 2 also embeds images, so generated images can later be found from text
  without a second index.
- Images go to the gateway's provider-native OpenAI path (`routed()` in the Agents SDK).
  Unified Billing does not cover OpenAI's image endpoint, so the gateway holds an OpenAI key
  of its own (BYOK, alias `default`); the code passes none. Language models stay on
  Unified Billing.
- Changing a default is a configuration change and needs no new ADR. Changing the split
  of jobs or a provider does. Changing the embedding model means re-embedding every memory
  into a new index, which D1 makes possible (ADR 0015).
