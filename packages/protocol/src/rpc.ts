/**
 * Contracts between services, called over Durable Object bindings.
 * These are not wire messages; clients never see them. Types only.
 */

export type RoomWiring = { room: true; agent: boolean; roundTrip: boolean };

export interface RoomRpc {
  pong(): Promise<'pong'>;
  /** Checks the Room → Agent → Room path. `selfName` is the name the caller addressed this room by. */
  checkWiring(selfName: string): Promise<RoomWiring>;
}

export interface AgentRpc {
  ping(): Promise<'pong'>;
  pingRoom(roomName: string): Promise<'pong'>;
}
