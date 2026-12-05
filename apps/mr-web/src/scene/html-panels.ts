import { createSystem } from '@iwsdk/core';
import { HtmlCanvasHost, type HtmlPanel, LocalSpace } from '../html-panel';
import { htmlPanelAccess } from './html-panel-access';

/**
 * Owns the canvas's `HtmlCanvasHost` and the session's `local` space, puts the scene's
 * `HtmlPanels` on the world, and each frame moves every live panel's root to where its
 * plane is, for the browser's XR input routing. Register it before the systems that create
 * panels, with a later priority than theirs, so it places panels after they moved them.
 */
export class HtmlPanelSystem extends createSystem({}) {
  private readonly panels = new Set<HtmlPanel>();
  private space!: LocalSpace;

  init(): void {
    const renderer = this.world.renderer;
    this.space = new LocalSpace(renderer.xr);
    this.cleanupFuncs.push(() => this.space.dispose());
    this.world.globals.htmlPanels = htmlPanelAccess(
      HtmlCanvasHost.for(renderer.domElement),
      renderer,
      (panel) => this.panels.add(panel),
    );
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
