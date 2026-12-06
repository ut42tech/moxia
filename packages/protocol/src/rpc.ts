/**
 * Contracts between services, called over Durable Object and service bindings, and the
 * headers api uses to hand a user to a room. These are not wire messages; clients never
 * see them.
 */
import type { AgentOutput } from './messages';

export { readRoomUser, setRoomUser, type RoomUser } from './room-user';

export type RoomWiring = { room: true; agent: boolean; roundTrip: boolean };

/** A room for the Room DO to create; api picks the id (spec 0002). Times are Unix ms. */
export type NewRoom = { id: string; createdBy: string; createdAt: number };

/** One finished utterance of the room's conversation. `startedAt` is Unix ms. */
export type TranscriptLine = { speaker: string; startedAt: number; text: string };

/** A user's request for a summary of a room's conversation (spec 0009). */
export type SummaryRequest = { roomId: string; userId: string; requestId: string };

/** A user's request for a picture of what a room is discussing (spec 0011). */
export type ImageRequest = { roomId: string; userId: string; requestId: string };

export interface RoomRpc {
  pong(): Promise<'pong'>;
  /** Writes the room's row in `moxia-room` (ADR 0024). Rejects if the id exists. */
  create(room: NewRoom): Promise<void>;
  /** Sets the room's title; api has checked that the room exists and the title is valid. */
  rename(id: string, title: string): Promise<void>;
  /** Checks the Room → Agent → Room path. `selfName` is the name the caller addressed this room by. */
  checkWiring(selfName: string): Promise<RoomWiring>;
  /** The latest `limit` utterances of the room's conversation, oldest first. */
  transcript(roomId: string, limit: number): Promise<TranscriptLine[]>;
  /** Relays an agent's output to the connections of `userId` in the room; keeps nothing. */
  deliver(roomId: string, userId: string, output: AgentOutput): Promise<void>;
}

export interface AgentRpc {
  ping(): Promise<'pong'>;
  pingRoom(roomName: string): Promise<'pong'>;
  /** Summarizes the room's conversation for the user; returns once the work has started. */
  summarize(request: SummaryRequest): Promise<void>;
  /** Starts drawing for the user; returns once the drawing has started or been refused. */
  drawImage(request: ImageRequest): Promise<void>;
  /**
   * The aspect of `imageId` when it is `userId`'s own finished picture, which they may share;
   * null otherwise (someone else's, unfinished, failed or unknown).
   */
  imageForShare(userId: string, imageId: string): Promise<{ aspect: number } | null>;
}

/** A signed-in user as other services know them: no email address (spec 0003). */
export type SessionUser = { id: string; name: string };

export interface AuthRpc {
  ping(): Promise<'pong'>;
  /** The session's user, or null when the token is not a live session. */
  sessionUser(token: string): Promise<SessionUser | null>;
}
