import { z } from 'zod';

/** Bump on any breaking change to the message shapes. */
export const PROTOCOL_VERSION = 1;

const protocol = z.literal(PROTOCOL_VERSION);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol }),
]);

/** Someone in a room: one entry per connection, so two tabs of one user are two entries. */
export const participant = z.object({
  connectionId: z.string(),
  userId: z.string(),
  name: z.string(),
});

export const serverMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('welcome'), protocol, roomId: z.string() }),
  /** Everyone in the room, sent to everyone in it on each join and leave. */
  z.object({ type: z.literal('participants'), participants: z.array(participant) }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
export type ServerMessage = z.infer<typeof serverMessage>;
export type Participant = z.infer<typeof participant>;

function parse<T>(schema: z.ZodType<T>, data: string): T | null {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}

/** Parses a message from a client. Returns null for bad JSON or an unknown shape; never throws. */
export function parseClientMessage(data: string): ClientMessage | null {
  return parse(clientMessage, data);
}

/** Parses a message from a service. Returns null for bad JSON or an unknown shape; never throws. */
export function parseServerMessage(data: string): ServerMessage | null {
  return parse(serverMessage, data);
}

export function encodeServerMessage(msg: ServerMessage): string {
  return JSON.stringify(msg);
}
