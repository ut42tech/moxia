import { createSystem } from '@iwsdk/core';
import { GrabFirst } from './pointers';

/**
 * The scene's one `GrabFirst` (`grabFirstOf(world)`): the user window's bar and resize arc and
 * every shared panel's bar add their parts to it. There must be only one, updated once a
 * frame, because each update sets every hand's touch on or off: a second one would undo the
 * first's. Register it before the systems that add parts.
 */
export class GrabFirstSystem extends createSystem({}) {
  private readonly grabFirst = new GrabFirst();

  init(): void {
    this.world.globals.grabFirst = this.grabFirst;
  }

  update(): void {
    if (this.world.renderer.xr.isPresenting) this.grabFirst.update(this.input);
  }
}
