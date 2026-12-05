import { linkStatus, statusLines } from '../room/room-status';
import type { RoomLink } from '../room/room-link';
import type { MicController } from '../speech/mic-controller';
import type { SummaryWindowReport } from './summary-window-report';

/**
 * The status as text over the page (spec 0001): for the desktop and the XR emulator, where
 * the page stays visible, and for the end-to-end tests that read it. The headset shows the
 * same lines on the left-hand panel.
 */
export function showStatus(
  link: RoomLink,
  roomLabel: string,
  mic: MicController,
  depth: () => boolean | null,
  summaryWindow: SummaryWindowReport,
): void {
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;top:8px;left:8px;z-index:10;margin:0;padding:8px;font:12px monospace;background:#000c;color:#fff;max-width:90vw;white-space:pre-wrap;pointer-events:none';
  document.body.append(box);
  const render = () => {
    const status = linkStatus(link, roomLabel, mic.state, depth());
    box.textContent = statusLines({ ...status, summaryWindow: summaryWindow.value }).join('\n');
  };
  link.onChange(render);
  mic.onChange(render);
  summaryWindow.onChange(render);
  render();
}
