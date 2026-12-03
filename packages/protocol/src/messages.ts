import { z } from 'zod';

/** Bump on any breaking change to the message shapes. */
export const PROTOCOL_VERSION = 3;

const protocol = z.literal(PROTOCOL_VERSION);

/**
 * Microphone audio (spec 0005, ADR 0009/0014): binary WebSocket frames of 16 kHz mono
 * little-endian Int16 PCM, sent only while the wearer speaks.
 */
export const AUDIO_SAMPLE_RATE = 16000;
/** 200 ms of audio; a larger binary frame closes the socket. */
export const MAX_AUDIO_FRAME_BYTES = (AUDIO_SAMPLE_RATE / 5) * 2;

/** The longest caption text; the room sends the end of a longer utterance (spec 0005). */
export const MAX_CAPTION_LENGTH = 2000;

/** The one shared item for now: a cube anyone in the room can grab (spec 0001). */
export const TEST_OBJECT_ID = 'test-object';

const finite = z.number().finite();
/** Metres in room coordinates (architecture rule 5): `[x, y, z]`. */
const vec3 = z.tuple([finite, finite, finite]);
/** A rotation as a quaternion `[x, y, z, w]`. */
const quat = z.tuple([finite, finite, finite, finite]);
const pose = { position: vec3, quaternion: quat };
const itemId = z.literal(TEST_OBJECT_ID);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol }),
  /** This connection's shared-space UUID (ADR 0003), or null without one. */
  z.object({ type: z.literal('space'), uuid: z.string().min(1).max(128).nullable() }),
  /** This connection's head pose. */
  z.object({ type: z.literal('head'), ...pose }),
  /** Asks to hold an item; the room answers with the item's state. */
  z.object({ type: z.literal('grab'), itemId }),
  /** Moves the item this connection holds. */
  z.object({ type: z.literal('move'), itemId, ...pose }),
  /** Lets go of the item this connection holds, where it was let go. */
  z.object({ type: z.literal('release'), itemId, ...pose }),
  /** This connection's microphone is on or off; audio frames are accepted only while on. */
  z.object({ type: z.literal('mic'), on: z.boolean() }),
  /** The voiced segment this connection was sending has ended. */
  z.object({ type: z.literal('speech-end') }),
]);

/**
 * Someone in a room: one entry per connection, so two tabs of one user are two entries.
 * `space` is the shared-space UUID that connection reported, or null.
 */
export const participant = z.object({
  connectionId: z.string(),
  userId: z.string(),
  name: z.string(),
  space: z.string().nullable(),
});

export const serverMessage = z.discriminatedUnion('type', [
  /** `connectionId` is this connection's entry in `participants`. */
  z.object({
    type: z.literal('welcome'),
    protocol,
    roomId: z.string(),
    connectionId: z.string(),
  }),
  /** Everyone in the room, sent to everyone in it on each join, leave and space change. */
  z.object({ type: z.literal('participants'), participants: z.array(participant) }),
  /** Another participant's head; never sent back to the connection it came from. */
  z.object({ type: z.literal('head'), connectionId: z.string(), ...pose }),
  /** An item's state: on join, and on each grab, move and release. */
  z.object({ type: z.literal('item'), itemId, ...pose, heldBy: z.string().nullable() }),
  /**
   * What a participant is saying, sent to everyone including the speaker. `text` is the whole
   * utterance so far; `final` is true once, when the utterance ends.
   */
  z.object({
    type: z.literal('caption'),
    connectionId: z.string(),
    utteranceId: z.string(),
    text: z.string().max(MAX_CAPTION_LENGTH),
    final: z.boolean(),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
export type ServerMessage = z.infer<typeof serverMessage>;
export type Participant = z.infer<typeof participant>;
export type Vec3 = z.infer<typeof vec3>;
export type Quat = z.infer<typeof quat>;
export type Pose = { position: Vec3; quaternion: Quat };
export type HeadMessage = Extract<ServerMessage, { type: 'head' }>;
export type ItemMessage = Extract<ServerMessage, { type: 'item' }>;
export type CaptionMessage = Extract<ServerMessage, { type: 'caption' }>;
/** An item's state as the room keeps it: the `item` message without its type. */
export type ItemState = Omit<ItemMessage, 'type'>;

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

export function encodeClientMessage(msg: ClientMessage): string {
  return JSON.stringify(msg);
}
