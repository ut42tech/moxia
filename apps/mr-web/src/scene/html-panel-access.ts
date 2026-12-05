import type { WebGLRenderer } from 'three';
import { type HtmlCanvasHost, HtmlPanel, type HtmlPanelOptions } from '../html-panel';
import { granted } from './session-features';

/**
 * The scene's HTML panels (ADR 0027), for systems: `htmlPanelsOf(world)`. This is the one
 * place that decides whether panels can be shown.
 *
 * Two questions, for two kinds of caller:
 * - `sessionGranted`: whether the open immersive session (if any) was granted
 *   `html-in-canvas`. The room's 2D page uses it for its 「要約」 button and its notice, so
 *   desktop and end-to-end browsers, which may not draw HTML into a canvas, keep the button
 *   (the panel's content is still in the DOM there).
 * - `supportedInSession`: whether panels are drawn now: the browser draws HTML into the
 *   canvas and the session was granted. The hand panel uses it, since in mixed reality the
 *   drawn panel is the only way to read a summary.
 */
export interface HtmlPanels {
  readonly host: HtmlCanvasHost;
  /** A new panel on the renderer's canvas, placed for XR input each frame until disposed. */
  create(options: HtmlPanelOptions): HtmlPanel;
  /** True outside a session; in one, whether it was granted `html-in-canvas`. */
  sessionGranted(): boolean;
  /** `host.supported && sessionGranted()`. */
  supportedInSession(): boolean;
}

/** The `HtmlPanels` of `host` on `renderer`; `created` hears of every new panel. */
export function htmlPanelAccess(
  host: HtmlCanvasHost,
  renderer: WebGLRenderer,
  created: (panel: HtmlPanel) => void,
): HtmlPanels {
  const sessionGranted = () => {
    const session = renderer.xr.getSession();
    return session === null || granted(session, 'html-in-canvas');
  };
  return {
    host,
    create: (options) => {
      const panel = new HtmlPanel(host, renderer, options);
      created(panel);
      return panel;
    },
    sessionGranted,
    supportedInSession: () => host.supported && sessionGranted(),
  };
}
