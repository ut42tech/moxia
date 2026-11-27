# 0015: Agent memory: D1 is the record, Vectorize is the index

- Status: Accepted; embedding model chosen by 0020 (EmbeddingGemma 2, 768 dimensions)
- Date: 2026-11-27
- Amends: 0010 (adds Vectorize as a derived index; details `agent_memory`)
- Builds on: 0013 (Workflows)
- Specs: 0004 (agent memory)

## Context

Each user has a personal agent. To help in a personal way, it has to remember its user
across rooms: what they care about, how they like to be helped, and what was discussed
before. `docs/architecture.md` deferred memory beyond a short profile; it is now designed,
because it is central to what the agent is.

Options checked in Cloudflare's documentation (2026-11):

- **Agent Memory**: a managed service that extracts facts, events, instructions and tasks
  from conversations, keeps them per profile and recalls them with hybrid search. It is in
  private beta and needs access.
- **Vectorize**: a vector database (generally available) with namespaces (up to 50,000 per
  index) and metadata filters.
- **Workers AI embedding models**, including Japanese (`plamo-embedding-1b`) and
  multilingual ones (`embeddinggemma-2`, `qwen3-embedding-0.6b`).
- **Agents SDK Session API** (experimental): conversation history and context blocks kept
  in the agent's own storage.

## Decision

### Three layers

1. **The current conversation**: the room log. The agent reads it from room events and D1;
   it does not keep a copy (one owner per piece of data, ADR 0010).
2. **Profile**: a short text about the user (interests, preferences, how they like to be
   helped). Always included in the agent's prompt.
3. **Long-term memories**: facts about the user and digests of past rooms. Searched when
   needed, not always included.

### Storage

- The record is the D1 table `agent_memory`, written only by the agent (and its
  Workflows). Each row has an id, the user id, a kind (`profile`, `fact`, `event`,
  `digest`), the text, the room it came from, timestamps, and which row it replaced, if
  any.
- **Vectorize is a derived index**: one index, one namespace per user, the vector id equal
  to the D1 row id, metadata for kind, room and time. It can be rebuilt from D1 at any
  time, so ADR 0010's rule that everything kept lives in D1 still holds.

### Writing

- Memories are written **after a room**, not after every utterance: when the user leaves,
  or after a quiet period. A Workflow (ADR 0013) runs it:
  1. extract candidate memories from the conversation with a model (structured output);
  2. compare each with similar existing memories and decide to add, replace or skip;
  3. write D1;
  4. embed and upsert into Vectorize.
- A newer fact on the same topic replaces the older one (the old row is kept and marked as
  replaced, so history is not lost).

### Reading

- The profile is always in the prompt.
- Long-term memories are a tool, `search_memory`, that the model calls when the
  conversation depends on the past. It queries the user's namespace and returns a few
  matches.

### Privacy and control

- Memory belongs to its user's agent. It informs what the agent shows its own user. The
  agent does not put remembered personal facts into public content.
- Users can see, delete and pause their agent's memory (spec 0004). Deleting removes the
  D1 rows and the vectors.

### Boundary

- Memory sits behind one class, `MemoryStore` (`write`, `search`, `list`, `delete`,
  `clear`), so the implementation can be replaced, e.g. by Agent Memory once it is
  available and compared.

### Embedding model

- Chosen after a retrieval test on Japanese conversation text. Candidates:
  `plamo-embedding-1b`, `embeddinggemma-2`, `qwen3-embedding-0.6b`. The model id is
  configuration. A Vectorize index has fixed dimensions, so changing the model means a new
  index, re-embedded from D1.

## Alternatives

- **Agent Memory**: least code, with extraction and supersession built in, but in private
  beta, with extraction we cannot inspect, and records that are harder to export in bulk
  than a D1 table. Kept as a replacement candidate behind `MemoryStore`.
- **Only the agent's own storage (Session API context blocks)**: simplest, but memories
  could not be listed or exported across agents (architecture rule 4), and there is no
  semantic search.
- **D1 full-text search without vectors**: no second store, but keyword search on Japanese
  text is weak without a proper tokenizer, and it cannot match by meaning.
- **AI Search**: managed retrieval over documents in R2; built for document collections,
  not small per-user memories that change often.

## Consequences

- One more product (Vectorize) and embedding calls on every memory write and search.
- D1 and Vectorize can briefly disagree: Vectorize upserts become searchable after a short
  delay, and deletes must reach both. D1 is authoritative; the index can be rebuilt.
- Memory quality depends on the extraction prompt and the embedding model; both need
  testing with real conversations.

## To verify

- [ ] Japanese retrieval quality of the candidate embedding models.
- [ ] Extraction: what gets remembered from a real room conversation, and what should not.
- [ ] `search_memory` latency inside an agent turn.
