import type { Pose, RoomSummary } from '@moxia/protocol';
import { DepthSensingSystem, Quaternion, Vector3, World, type WorldOptions } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { RoomConnection } from '../room/room-connection';
import { roomLabel } from '../room/room-label';
import { RoomLink } from '../room/room-link';
import { fetchGallery, fetchImage } from '../session/images-api';
import type { SpaceSource } from '../room/shared-space';
import { serviceUrls } from '../service-urls';
import { MicController } from '../speech/mic-controller';
import { Microphone } from '../speech/microphone';
import { askBeforeMixedReality } from '../speech/mic-permission';
import { CaptionViewSystem } from './caption-view';
import { sessionDepth } from './depth';
import { GrabFirstSystem } from './grab-first-system';
import { HeadSyncSystem } from './head-sync';
import { HtmlPanelSystem } from './html-panels';
import { MixedRealityEntry } from './mixed-reality-entry';
import { ImagesControl } from './images-control';
import { SummaryControl, type SceneControls } from './scene-controls';
import { hideCursors, turnOffRays } from './pointers';
import { requestSessionFeatures, SESSION_FEATURES } from './session-features';
import { htmlPanelsOf } from './room-globals';
import { UserWindowSystem } from './user-window';
import { PalmButtonSystem } from './palm-button';
import { WindowRecall } from './window-recall';
import { HeadMarkers } from './head-markers';
import { WindowReport } from './window-report';
import { TestObjectSystem } from './test-object';
import { showStatus } from './status-view';
import { SpacePanelsSystem } from './space-panels';

/**
 * IWSDK's options with Quest Browser's shared space as the reference space (ADR 0003). The
 * config file's schema has no `shared`, so it is set here; IWSDK falls back to
 * `local-floor` where the browser does not grant it (the emulator, the flag off).
 */
function sharedSpaceOptions(): WorldOptions {
  const xr = projectOptions.xr ?? {};
  return {
    ...projectOptions,
    xr: {
      ...xr,
      referenceSpace: { type: 'shared', fallbackOrder: ['local-floor'] },
    },
  } as unknown as WorldOptions;
}

/**
 * This user's head in room coordinates while in mixed reality with the shared space
 * settled (as head-sync sends it), or null: outside mixed reality a panel goes to the start.
 */
function ownHead(world: World, link: RoomLink): Pose | null {
  if (!world.renderer.xr.isPresenting || !link.visible) return null;
  const position = world.player.head.getWorldPosition(new Vector3());
  const rotation = world.player.head.getWorldQuaternion(new Quaternion());
  return {
    position: [position.x, position.y, position.z],
    quaternion: [rotation.x, rotation.y, rotation.z, rotation.w],
  };
}

/** Whether this browser can open the immersive mixed-reality session the scene uses. */
async function mixedRealitySupported(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported('immersive-ar')) ?? false;
  } catch {
    return false;
  }
}

/**
 * Joins `room`, creates the IWSDK World in the container and registers the systems. Call
 * once. `token` returns the session's bearer token. Resolves with what the page can do with
 * the scene: enter mixed reality (spec 0006) and ask for a summary (spec 0009).
 */
export async function startScene(
  container: HTMLDivElement,
  token: () => string | null,
  room: RoomSummary,
): Promise<SceneControls> {
  const urls = serviceUrls(location, import.meta.env);
  const value = token();
  const connection = new RoomConnection({ api: urls.api, token: value ?? '', roomId: room.id });
  const link = new RoomLink(connection, undefined, undefined, {
    roomId: room.id,
    roomTitle: room.title,
  });
  const mic = new MicController(new Microphone(), connection);
  let created: World | undefined;
  const bearer = value ?? '';
  const images = new ImagesControl(
    link,
    {
      page: (before) => fetchGallery(urls.api, bearer, before),
      image: (imageId) => fetchImage(urls.api, bearer, imageId),
    },
    () => (created === undefined ? null : ownHead(created, link)),
  );
  const windowReport = new WindowReport();
  showStatus(link, roomLabel(room), mic, () => sessionDepth(created?.session), windowReport);
  (value === null ? Promise.reject(new Error('not signed in')) : connection.connect()).then(
    () => {
      link.setHello(`welcome from room ${room.id}`);
      // A microphone turned on before the socket opened told nobody.
      mic.announce();
    },
    (error: unknown) => link.setHello(error instanceof Error ? error : new Error(String(error))),
  );
  connection.onClosed((code) => link.setHello(new Error(`disconnected (${code})`)));

  // Before mixed reality: its session cannot show the browser's microphone prompt.
  void askBeforeMixedReality();
  if (navigator.xr) requestSessionFeatures(navigator.xr, SESSION_FEATURES);
  const world = await World.create(container, sharedSpaceOptions());
  created = world;
  world.globals.room = link;
  world.globals.images = images;
  world.globals.mic = mic;
  world.globals.userWindow = windowReport;
  world.globals.windowRecall = new WindowRecall();
  world.globals.headMarkers = new HeadMarkers();
  // Spec 0007: real things hide the entities marked DepthOccludable, where depth is given.
  world.registerSystem(DepthSensingSystem, {
    configData: { enableDepthTexture: true, enableOcclusion: true, useFloat32: true },
  });
  world.registerSystem(HeadSyncSystem);
  world.registerSystem(CaptionViewSystem);
  world.registerSystem(TestObjectSystem);
  // Before the systems that create drawn HTML.
  world.registerSystem(HtmlPanelSystem);
  world.registerSystem(GrabFirstSystem);
  world.registerSystem(UserWindowSystem);
  world.registerSystem(SpacePanelsSystem);
  world.registerSystem(PalmButtonSystem);
  const entry = new MixedRealityEntry(await mixedRealitySupported(), () => world.launchXR());
  const xr = world.renderer.xr;
  xr.addEventListener('sessionstart', () => {
    turnOffRays(world.input);
    hideCursors(world.input);
    entry.setActive(true);
    link.startSession(xr.getReferenceSpace() as SpaceSource | null);
    // Spec 0005: on when the browser allows it here; otherwise the window's button.
    void mic.start();
  });
  xr.addEventListener('sessionend', () => {
    entry.setActive(false);
    mic.stop();
    link.endSession();
  });
  // The page keys on the session's grant only (see HtmlPanels), so desktop browsers keep it.
  const panels = htmlPanelsOf(world);
  const summary = new SummaryControl(link, () => !panels.sessionGranted());
  return { entry, summary, images };
}
