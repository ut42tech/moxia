import { z } from 'zod';

/** Bump on any breaking change to the message shapes. */
export const PROTOCOL_VERSION = 1;

const protocol = z.literal(PROTOCOL_VERSION);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol }),
]);

export const serverMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('welcome'), protocol, roomId: z.string() }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
export type ServerMessage = z.infer<typeof serverMessage>;

/** Parses a message from a client. Returns null for bad JSON or an unknown shape; never throws. */
export function parseClientMessage(data: string): ClientMessage | null {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const result = clientMessage.safeParse(json);
  return result.success ? result.data : null;
}

export function encodeServerMessage(msg: ServerMessage): string {
  return JSON.stringify(msg);
}
