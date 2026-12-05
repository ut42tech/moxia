import { createSystem } from '@iwsdk/core';
import { HtmlCanvasHost } from '../html-panel';
import { htmlPanelAccess } from './html-panel-access';

/**
 * Puts the scene's `HtmlPanels` on the world (`htmlPanelsOf`), with the `HtmlCanvasHost` of
 * the renderer's canvas. Drawn HTML takes no input (ADR 0030), so nothing is placed per frame.
 * Register it before the systems that create drawn HTML.
 */
export class HtmlPanelSystem extends createSystem({}) {
  init(): void {
    const renderer = this.world.renderer;
    this.world.globals.htmlPanels = htmlPanelAccess(
      HtmlCanvasHost.for(renderer.domElement),
      renderer,
    );
  }
}
