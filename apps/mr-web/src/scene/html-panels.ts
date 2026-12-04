import { createSystem } from '@iwsdk/core';
import { HtmlCanvasHost, HtmlPanel, type HtmlPanelOptions, LocalSpace } from '../html-panel';
import { granted } from './session-features';

/** The scene's HTML panels (ADR 0027), for systems: `htmlPanelsOf(world)`. */
export interface HtmlPanels {
  readonly host: HtmlCanvasHost;
  /** A new panel on the renderer's canvas, placed for XR input each frame until disposed. */
  create(options: HtmlPanelOptions): HtmlPanel;
  /**
   * Whether panels are drawn now: the browser can draw HTML into the canvas and, in an
   * immersive session, the session was granted `html-in-canvas`.
   */
  supportedInSession(): boolean;
}

/**
 * Owns the canvas's `HtmlCanvasHost` and the session's `local` space, and each frame moves
 * every live panel's root to where its plane is, for the browser's XR input routing.
 * Register it before the systems that create panels, with a later priority than theirs, so
 * it places panels after they moved them.
 */
export class HtmlPanelSystem extends createSystem({}) {
  private readonly panels = new Set<HtmlPanel>();
  private space!: LocalSpace;

  init(): void {
    const renderer = this.world.renderer;
    const host = HtmlCanvasHost.for(renderer.domElement);
    this.space = new LocalSpace(renderer.xr);
    this.cleanupFuncs.push(() => this.space.dispose());
    const panels: HtmlPanels = {
      host,
      create: (options) => {
        const panel = new HtmlPanel(host, renderer, options);
        this.panels.add(panel);
        return panel;
      },
      supportedInSession: () => {
        const session = renderer.xr.getSession();
        return host.supported && (session === null || granted(session, 'html-in-canvas'));
      },
    };
    this.world.globals.htmlPanels = panels;
  }

  update(): void {
    const localFromWorld = this.space.update(this.world.renderer.xr.getFrame() ?? undefined);
    for (const panel of this.panels) {
      // A disposed panel's root has left the canvas.
      if (panel.root.parentNode === null) this.panels.delete(panel);
      else panel.syncXr(localFromWorld);
    }
  }
}
