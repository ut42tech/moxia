import type { WebGLRenderer } from 'three';
import { type HtmlCanvasHost, HtmlContent, type HtmlContentOptions } from '../html-panel';
import { whenFontReady } from './canvas-font';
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
 *   canvas and the session was granted. The user window uses it, since in mixed reality the
 *   drawn panel is the only way to read a summary.
 */
export interface HtmlPanels {
  readonly host: HtmlCanvasHost;
  /** New drawn HTML on the renderer's canvas (display only, ADR 0030). */
  create(options?: HtmlContentOptions): HtmlContent;
  /** True outside a session; in one, whether it was granted `html-in-canvas`. */
  sessionGranted(): boolean;
  /** `host.supported && sessionGranted()`. */
  supportedInSession(): boolean;
}

/** The panels' text is drawn by the browser, so the first upload waits for both weights. */
const PANEL_FONTS = ['400 16px "LINE Seed JP"', '700 16px "LINE Seed JP"'];

/** The `HtmlPanels` of `host` on `renderer`. */
export function htmlPanelAccess(host: HtmlCanvasHost, renderer: WebGLRenderer): HtmlPanels {
  const sessionGranted = () => {
    const session = renderer.xr.getSession();
    return session === null || granted(session, 'html-in-canvas');
  };
  return {
    host,
    create: (options) =>
      new HtmlContent(host, renderer, {
        beforeFirstPaint: (text) =>
          Promise.all(PANEL_FONTS.map((font) => whenFontReady(font, text))).then(() => {}),
        ...options,
      }),
    sessionGranted,
    supportedInSession: () => host.supported && sessionGranted(),
  };
}
