import type { RoomSummary } from '@moxia/protocol';
import { World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { RoomConnection } from '../room/room-connection';
import { roomLabel } from '../room/room-label';
import { RoomLink } from '../room/room-link';
import { serviceUrls } from '../service-urls';
import { HeadSyncSystem } from './head-sync';
import { requestSharedFeature } from './shared-feature';
import { requestSharedSpace, type SharedRequestSession } from './shared-request';
import { StatusPanelSystem } from './status-panel';
import { TestObjectSystem } from './test-object';
import { showStatus } from './status-view';

/**
 * Joins `room`, creates the IWSDK World in the container and registers the systems. Call
 * once. `token` returns the session's bearer token.
 */
export async function startScene(
  container: HTMLDivElement,
  token: () => string | null,
  room: RoomSummary,
): Promise<void> {
  const urls = serviceUrls(location, import.meta.env);
  const value = token();
  const connection = new RoomConnection({ api: urls.api, token: value ?? '', roomId: room.id });
  const link = new RoomLink(connection);
  showStatus(link, roomLabel(room));
  (value === null ? Promise.reject(new Error('not signed in')) : connection.connect()).then(
    () => link.setHello(`welcome from room ${room.id}`),
    (error: unknown) => link.setHello(error instanceof Error ? error : new Error(String(error))),
  );
  connection.onClosed((code) => link.setHello(new Error(`disconnected (${code})`)));

  if (navigator.xr) requestSharedFeature(navigator.xr);
  // IWSDK opens the session in `local-floor` (its default); the shared space replaces it on
  // the first frame (ADR 0003).
  const world = await World.create(container, projectOptions);
  world.globals.room = link;
  world.registerSystem(HeadSyncSystem);
  world.registerSystem(TestObjectSystem);
  world.registerSystem(StatusPanelSystem);
  const xr = world.renderer.xr;
  let sessions = 0;
  xr.addEventListener('sessionstart', () => {
    const session = xr.getSession();
    if (session === null) return;
    const current = ++sessions;
    link.beginSession();
    void requestSharedSpace(session as unknown as SharedRequestSession).then(({ space, note }) => {
      if (current !== sessions) return;
      console.info(`[moxia] ${note}`);
      if (space !== null) xr.setReferenceSpace(space as unknown as XRReferenceSpace);
      link.startSession(space, note);
    });
  });
  xr.addEventListener('sessionend', () => {
    sessions++;
    link.endSession();
  });
}
