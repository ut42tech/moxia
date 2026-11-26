/**
 * Wire protocol shared by apps/client and apps/server.
 * Bump PROTOCOL_VERSION on any breaking change to the message shapes.
 */
export const PROTOCOL_VERSION = 1;

export type ClientMessage = {
  type: 'hello';
  protocol: typeof PROTOCOL_VERSION;
  userId: string;
};

export type ServerMessage = {
  type: 'welcome';
  protocol: typeof PROTOCOL_VERSION;
  peers: string[];
};
