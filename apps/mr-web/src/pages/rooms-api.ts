import type { RoomSummary } from '@moxia/protocol';

/** The room list as the pages use it; main.tsx binds it to api and the session's token. */
export interface RoomsApi {
  list(): Promise<RoomSummary[]>;
  /** One room, or null when it does not exist. */
  get(id: string): Promise<RoomSummary | null>;
  create(): Promise<RoomSummary>;
  rename(id: string, title: string): Promise<RoomSummary>;
}
