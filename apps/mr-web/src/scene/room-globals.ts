import type { World } from '@iwsdk/core';
import type { RoomLink } from '../room/room-link';
import type { ImagesControl } from './images-control';
import type { GrabFirst } from './pointers';
import type { HeadMarkers } from './head-markers';
import type { HtmlPanels } from './html-panel-access';
import type { MicController } from '../speech/mic-controller';
import type { WindowRecall } from './window-recall';
import type { WindowReport } from './window-report';

/** The room link `startScene` puts on the world, for systems (they are built by IWSDK). */
export function roomLinkOf(world: World): RoomLink {
  const link = world.globals.room as RoomLink | undefined;
  if (link === undefined) throw new Error('startScene did not set world.globals.room');
  return link;
}

/** The microphone controller `startScene` puts on the world (spec 0005). */
export function micOf(world: World): MicController {
  const mic = world.globals.mic as MicController | undefined;
  if (mic === undefined) throw new Error('startScene did not set world.globals.mic');
  return mic;
}

/** The scene's HTML panels, which `HtmlPanelSystem` puts on the world (ADR 0027). */
export function htmlPanelsOf(world: World): HtmlPanels {
  const panels = world.globals.htmlPanels as HtmlPanels | undefined;
  if (panels === undefined) throw new Error('HtmlPanelSystem is not registered');
  return panels;
}

/** Where the user window is and its page, for the page's status text (`startScene` sets it). */
export function windowReportOf(world: World): WindowReport {
  const report = world.globals.userWindow as WindowReport | undefined;
  if (report === undefined) throw new Error('startScene did not set world.globals.userWindow');
  return report;
}

/** The palm button's request to bring the user window back (spec 0010; `startScene` sets it). */
export function windowRecallOf(world: World): WindowRecall {
  const recall = world.globals.windowRecall as WindowRecall | undefined;
  if (recall === undefined) throw new Error('startScene did not set world.globals.windowRecall');
  return recall;
}

/** The user's pictures and the room's panels (spec 0011; `startScene` sets it). */
export function imagesOf(world: World): ImagesControl {
  const images = world.globals.images as ImagesControl | undefined;
  if (images === undefined) throw new Error('startScene did not set world.globals.images');
  return images;
}

/** The scene's one `GrabFirst`, which `GrabFirstSystem` puts on the world. */
export function grabFirstOf(world: World): GrabFirst {
  const grabFirst = world.globals.grabFirst as GrabFirst | undefined;
  if (grabFirst === undefined) throw new Error('GrabFirstSystem is not registered');
  return grabFirst;
}

/** Whether the other people's head markers show (spec 0001; `startScene` sets it). */
export function headMarkersOf(world: World): HeadMarkers {
  const markers = world.globals.headMarkers as HeadMarkers | undefined;
  if (markers === undefined) throw new Error('startScene did not set world.globals.headMarkers');
  return markers;
}
