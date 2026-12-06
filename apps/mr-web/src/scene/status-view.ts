import { linkStatus, statusLines } from '../room/room-status';
import type { RoomLink } from '../room/room-link';
import type { MicController } from '../speech/mic-controller';
import type { WindowReport } from './window-report';

/**
 * The status as text over the page (spec 0001): for the desktop and the XR emulator, where
 * the page stays visible, and for the end-to-end tests that read it. The headset shows the
 * same lines on the user window's Status page.
 */
export function showStatus(
  link: RoomLink,
  roomLabel: string,
  mic: MicController,
  depth: () => boolean | null,
  windowReport: WindowReport,
): void {
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;top:8px;left:8px;z-index:10;margin:0;padding:8px;font:12px monospace;background:#000c;color:#fff;max-width:90vw;white-space:pre-wrap;pointer-events:none';
  document.body.append(box);
  const render = () => {
    const status = linkStatus(link, roomLabel, mic.state, depth());
    box.textContent = statusLines({
      ...status,
      window: windowReport.value,
      palm: windowReport.palm,
      panels: windowReport.panels,
      gallery: windowReport.gallery,
    }).join('\n');
  };
  link.onChange(render);
  mic.onChange(render);
  windowReport.onChange(render);
  render();
}
