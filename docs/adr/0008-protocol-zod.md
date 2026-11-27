# 0008: Define the wire protocol with Zod 4

- Status: Accepted
- Date: 2026-11-27

## Context

Clients talk to services over WebSocket (and HTTP). Today the protocol is plain TypeScript
types, which give no runtime validation and cannot be used by future Unity (C#) or SwiftUI
clients.

## Decision

- `packages/protocol` defines every message as a Zod 4 schema, with discriminated unions on
  `type`. TypeScript types are inferred from the schemas.
- Services validate every incoming message. Use regular Zod everywhere (one style; the
  protocol package decides what clients bundle).
- The package exports JSON Schema (`z.toJSONSchema`) so non-TypeScript clients can generate
  their types from it.
- The same schema library is used for AI SDK tool inputs and structured outputs.
- `PROTOCOL_VERSION` stays; bump it on breaking changes.

## Alternatives

- Protocol Buffers: compact and multi-language from the start, but adds a code generator and
  a second schema language for a few message types.
- Valibot or ArkType: smaller or terser, but the AI SDK and Agents SDK examples and
  integrations are written around Zod.

## Consequences

- Message shapes are checked at runtime at every service boundary.
- Non-TypeScript clients depend on generated code from the exported JSON Schema.
