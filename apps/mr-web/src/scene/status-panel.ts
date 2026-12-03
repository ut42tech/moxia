import { createSystem, Group, PanelDocument, PanelUI, type Entity } from '@iwsdk/core';
import { linkStatus, panelText } from '../room/room-status';
import { roomLinkOf } from './room-globals';

/** The panel is 400 UIKit units (4 m) wide; this makes it 12 cm. */
const SCALE = 0.03;

type TextElement = { setProperties(props: { text: string }): void };
type Document = { getElementById(id: string): TextElement | undefined };

/**
 * A small status panel on the left controller or hand (spec 0001: each headset shows its
 * UUID and alignment state). It is the user's own UI: never synced, shown in every state,
 * also while the shared space is pending.
 */
export class StatusPanelSystem extends createSystem({
  panels: { required: [PanelUI, PanelDocument] },
}) {
  private panel!: Entity;
  private dirty = true;

  init(): void {
    const holder = new Group();
    holder.name = 'Status Panel';
    holder.scale.setScalar(SCALE);
    // Above the grip, tilted back toward the face.
    holder.position.set(0, 0.07, -0.02);
    holder.rotation.x = -Math.PI / 4;
    this.panel = this.world.createTransformEntity(holder, {
      parent: this.world.playerSpaceEntities.gripSpaces.left,
      persistent: true,
    });
    this.panel.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/status.uikitml` });
    this.cleanupFuncs.push(roomLinkOf(this.world).onChange(() => (this.dirty = true)));
    this.queries.panels.subscribe('qualify', () => (this.dirty = true));
  }

  update(): void {
    if (!this.dirty || !this.panel.hasComponent(PanelDocument)) return;
    const document = this.panel.getValue(PanelDocument, 'document') as Document | undefined;
    if (document === undefined) return;
    this.dirty = false;
    const text = panelText(linkStatus(roomLinkOf(this.world), ''));
    for (const [id, value] of Object.entries(text)) {
      document.getElementById(id)?.setProperties({ text: value });
    }
  }
}
