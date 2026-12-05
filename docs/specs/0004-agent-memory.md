# 0004: Agent memory

- Status: Draft
- Related: ADR 0015 (memory storage), ADR 0013 (Workflows), spec 0003 (users), spec 0002 (rooms)

## Goal

A user's agent remembers them across rooms, so its help becomes more personal over time:
it knows what they care about, how they like to be helped, and what was discussed before.
The user stays in control of what is remembered.

## Behavior

1. **During a room**, the agent uses the conversation so far, as before.
2. **After a room** (when the user leaves, or the room has been quiet for a while), the
   agent writes down what is worth keeping: things about the user (interests,
   preferences, how they like to receive help) and a short digest of the discussion.
3. **In later rooms**, the agent recalls relevant memories when they help, e.g. an earlier
   discussion on the same topic, or the user's preferred kind of summary. It does not
   recite memories that do not help.
4. **Memory is private.** Only the user's own agent uses it. The agent may use it to decide
   what to show its own user; it does not put remembered personal facts into content shared
   with the room.
5. **The user can see what their agent remembers**, on the 2D page before entering mixed
   reality: a list of memories, newest first, with where each came from (room and date).
6. **The user can delete** a single memory or everything.
7. **The user can pause memory.** While paused, the agent neither writes nor reads
   long-term memory; it still uses the current room's conversation.
8. **An operator can clear an account's memory**, e.g. for shared or demo accounts (a
   command until the console exists).

## Acceptance criteria

- [ ] After a room, the user's memory list shows new items from that room.
- [ ] In a new room, when the conversation touches an earlier topic, the agent's output
      reflects the earlier discussion.
- [ ] Content the agent shares with the room contains no remembered personal facts.
- [ ] Deleting a memory removes it from the list and from recall; deleting everything
      leaves an empty list and nothing recalled.
- [ ] While memory is paused, no memories are written and none are recalled.
- [ ] An operator command clears an account's memory.
- [ ] One user's memories are never recalled for another user.

## Out of scope

- Sharing memories between users or agents.
- Editing memory text by hand (delete and let the agent relearn).
- Importing memories from other services, and exposing memory outside Moxia (e.g. MCP).
- Managing memory in the console.

## Open questions

- When an operator removes a room, should the memories and outputs made from it be deleted
  (D1 first, then vectors with the same ids)? Planned, not built. Outputs are kept by the
  agent (ADR 0028).
