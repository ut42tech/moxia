import type { World } from '@iwsdk/core';
import type { RoomLink } from '../room/room-link';
import type { HtmlPanels } from './html-panel-access';
import type { MicController } from '../speech/mic-controller';
import type { SummaryWindowReport } from './summary-window-report';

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

/** Where the summary window is, for the page's status text (`startScene` sets it). */
export function summaryWindowReportOf(world: World): SummaryWindowReport {
  const report = world.globals.summaryWindow as SummaryWindowReport | undefined;
  if (report === undefined) throw new Error('startScene did not set world.globals.summaryWindow');
  return report;
}
