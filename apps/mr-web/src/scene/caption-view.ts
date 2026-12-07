import { createSystem, Group, type Entity } from '@iwsdk/core';
import { CaptionSprite } from './caption-sprite';
import { roomLinkOf } from './room-globals';

/** Above the head marker's centre, clear of its name label. */
const ABOVE_HEAD_M = 0.32;
const WIDTH_M = 0.6;

/**
 * Captions above the other participants' heads (spec 0005), facing the viewer. Shown only
 * where their head markers are: in a session, aligned, and for heads heard from recently.
 */
export class CaptionViewSystem extends createSystem({}) {
  private readonly views = new Map<string, { entity: Entity; caption: CaptionSprite }>();

  update(): void {
    const link = roomLinkOf(this.world);
    const fresh = link.freshHeads();
    for (const [id, view] of this.views) {
      if (!link.heads.has(id)) {
        view.caption.dispose();
        view.entity.dispose();
        this.views.delete(id);
      }
    }
    for (const [id, pose] of link.heads) {
      let view = this.views.get(id);
      if (view === undefined) {
        const caption = new CaptionSprite(WIDTH_M);
        const holder = new Group();
        holder.name = 'Caption';
        holder.add(caption.sprite);
        view = { entity: this.world.createTransformEntity(holder, { persistent: true }), caption };
        this.views.set(id, view);
      }
      const current = link.captions.current(id);
      const show = link.visible && fresh.has(id) && current !== null;
      view.caption.set(show ? { name: link.nameOf(id), ...current } : null);
      const object = view.entity.object3D;
      if (object === undefined) continue;
      object.position.set(pose.position[0], pose.position[1] + ABOVE_HEAD_M, pose.position[2]);
    }
  }
}
