import { z } from 'zod';

/** Bump on any breaking change to the message shapes. */
export const PROTOCOL_VERSION = 6;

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

/** The longest agent output text, in characters (spec 0009). */
export const MAX_AGENT_OUTPUT_LENGTH = 8000;

/**
 * How long a summary may take (spec 0009), one limit per side, each longer than the one
 * before so a request always ends at the innermost side that is still working:
 * - the agent ends a model stream still running after `SUMMARY_TIMEOUT_MS` as `error`;
 * - the room takes the user's next request after `SUMMARY_IN_FLIGHT_MS` even without a final
 *   output, in case the agent died without delivering one;
 * - the client stops waiting after `SUMMARY_CLIENT_WAIT_MS`, once the room would take a new
 *   request, and shows the request as failed.
 */
export const SUMMARY_TIMEOUT_MS = 90_000;
export const SUMMARY_IN_FLIGHT_MS = 120_000;
export const SUMMARY_CLIENT_WAIT_MS = 125_000;

/** The cube anyone in the room can grab (spec 0001). */
export const TEST_OBJECT_ID = 'test-object';

/** At most this many drawings in progress per user (spec 0011). */
export const MAX_DRAWINGS_IN_PROGRESS = 10;
/**
 * A drawing still in progress after this long counts as failed (spec 0011): its job died
 * without reporting. It no longer holds one of the user's places, and lists as failed.
 */
export const IMAGE_IN_PROGRESS_MS = 300_000;

/** A shared panel's width when it is shared, in metres (spec 0011). */
export const PANEL_WIDTH = 0.6;
/** How narrow and how wide anyone can make a panel, in metres (spec 0011). */
export const PANEL_WIDTH_LIMITS = { min: 0.3, max: 1.2 } as const;

const finite = z.number().finite();
const panelWidth = finite.min(PANEL_WIDTH_LIMITS.min).max(PANEL_WIDTH_LIMITS.max);
/** Metres in room coordinates (architecture rule 5): `[x, y, z]`. */
const vec3 = z.tuple([finite, finite, finite]);
/** A rotation as a quaternion `[x, y, z, w]`. */
const quat = z.tuple([finite, finite, finite, finite]);
const pose = { position: vec3, quaternion: quat };
/** The cube, or a panel's id (a UUID the room makes). */
const itemId = z.union([z.literal(TEST_OBJECT_ID), z.string().uuid()]);

/** What an item is: the cube, or a picture someone shared (spec 0011). */
export const itemContent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cube') }),
  z.object({
    kind: z.literal('image'),
    imageId: z.string().uuid(),
    /** Width over height. */
    aspect: finite.positive(),
    /** The name of the participant who shared it. */
    sharedBy: z.string(),
    /** The panel's width in metres; its height follows from `aspect`. */
    width: panelWidth,
  }),
]);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), protocol }),
  /** This connection's shared-space UUID (ADR 0003), or null without one. */
  z.object({ type: z.literal('space'), uuid: z.string().min(1).max(128).nullable() }),
  /** This connection's head pose. */
  z.object({ type: z.literal('head'), ...pose }),
  /** Asks to hold an item; the room answers with the item's state. */
  z.object({ type: z.literal('grab'), itemId }),
  /** Moves the item this connection holds; `width` resizes a panel (the cube ignores it). */
  z.object({ type: z.literal('move'), itemId, ...pose, width: panelWidth.optional() }),
  /** Lets go of the item this connection holds, where (and as wide as) it was let go. */
  z.object({ type: z.literal('release'), itemId, ...pose, width: panelWidth.optional() }),
  /** This connection's microphone is on or off; audio frames are accepted only while on. */
  z.object({ type: z.literal('mic'), on: z.boolean() }),
  /** The voiced segment this connection was sending has ended. */
  z.object({ type: z.literal('speech-end') }),
  /** Asks this user's agent to summarize the conversation so far (spec 0009). */
  z.object({ type: z.literal('summary-request'), requestId: z.string().uuid() }),
  /** Asks this user's agent to draw what is being discussed (spec 0011). */
  z.object({ type: z.literal('image-request'), requestId: z.string().uuid() }),
  /** Shares one of this user's pictures into the room, at a pose the client chose. */
  z.object({ type: z.literal('image-share'), imageId: z.string().uuid(), ...pose }),
  /** Deletes a panel from the space; the client has asked for confirmation. */
  z.object({ type: z.literal('item-delete'), itemId }),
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

/** What a user's agent sends back to that user (spec 0009, 0011), one schema per kind. */
export const agentOutputMessage = z.discriminatedUnion('kind', [
  /**
   * What a user's agent says back, sent only to the connections of the user who asked (spec 0009).
   * `text` is the whole output so far; `status` is `streaming` until it ends in `done` or `error`.
   */
  z.object({
    type: z.literal('agent-output'),
    requestId: z.string(),
    kind: z.literal('summary'),
    status: z.enum(['streaming', 'done', 'error']),
    text: z.string().max(MAX_AGENT_OUTPUT_LENGTH),
  }),
  /**
   * A drawing's progress (spec 0011), to the requester's connections only. `imageId` is null
   * only when the drawing never started (`busy`, or the agent could not start it).
   */
  z.object({
    type: z.literal('agent-output'),
    requestId: z.string(),
    kind: z.literal('image'),
    status: z.enum(['pending', 'done', 'error']),
    imageId: z.string().uuid().nullable(),
    reason: z.enum(['busy', 'no-conversation', 'failed']).nullable(),
  }),
]);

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
  z.object({
    type: z.literal('item'),
    itemId,
    ...pose,
    heldBy: z.string().nullable(),
    content: itemContent,
  }),
  /** A panel was deleted from the space; `by` is the name of who deleted it. */
  z.object({ type: z.literal('item-removed'), itemId, by: z.string() }),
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
  agentOutputMessage,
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
export type AgentOutputMessage = Extract<ServerMessage, { type: 'agent-output' }>;
export type ItemRemovedMessage = Extract<ServerMessage, { type: 'item-removed' }>;
export type ItemContent = z.infer<typeof itemContent>;
type WithoutType<T> = T extends unknown ? Omit<T, 'type'> : never;
/** An agent's output as the agent hands it to the room: the message without its type. */
export type AgentOutput = WithoutType<AgentOutputMessage>;
export type SummaryOutput = Extract<AgentOutput, { kind: 'summary' }>;
export type ImageOutput = Extract<AgentOutput, { kind: 'image' }>;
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
