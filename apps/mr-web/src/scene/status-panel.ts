import { createSystem, Group, PanelDocument, PanelUI, type Entity } from '@iwsdk/core';
import { linkStatus, panelText } from '../room/room-status';
import { levelFraction } from '../speech/level-meter';
import { GATE } from '../speech/voice-gate';
import { sessionDepth } from './depth';
import { CaptionSprite } from './caption-sprite';
import { micOf, roomLinkOf } from './room-globals';

/** The panel is 400 UIKit units (4 m) wide; this makes it 12 cm. */
const SCALE = 0.03;
/** The level meter's width in UIKit units (status.uikitml's `.meter`). */
const METER_WIDTH = 360;

type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
};
type Document = { getElementById(id: string): Element | undefined };

/**
 * A small status panel on the left controller or hand (spec 0001: each headset shows its
 * UUID and alignment state; spec 0005: the microphone, its level against the threshold, and
 * the user's own caption). It is the user's own UI: never synced, shown in every state,
 * also while the shared space is pending.
 */
export class StatusPanelSystem extends createSystem({
  panels: { required: [PanelUI, PanelDocument] },
}) {
  private panel!: Entity;
  private readonly ownCaption = new CaptionSprite(0.16);
  private dirty = true;
  private wired = false;
  private shownLevel = -1;

  init(): void {
    const holder = new Group();
    holder.name = 'Status Panel';
    // Above the grip, tilted back toward the face.
    holder.scale.setScalar(SCALE);
    holder.position.set(0, 0.07, -0.02);
    holder.rotation.x = -Math.PI / 4;
    // The user's own caption, 8.5 cm under the panel's centre (its UIKit font has no
    // Japanese glyphs). The holder is scaled, so the sprite is scaled back.
    const sprite = this.ownCaption.sprite;
    sprite.scale.divideScalar(SCALE);
    sprite.position.set(0, -0.085 / SCALE, 0);
    holder.add(sprite);
    this.panel = this.world.createTransformEntity(holder, {
      parent: this.world.playerSpaceEntities.gripSpaces.left,
      persistent: true,
    });
    this.panel.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/status.uikitml` });
    this.cleanupFuncs.push(roomLinkOf(this.world).onChange(() => (this.dirty = true)));
    this.cleanupFuncs.push(micOf(this.world).onChange(() => (this.dirty = true)));
    this.queries.panels.subscribe('qualify', () => (this.dirty = true));
  }

  update(): void {
    const link = roomLinkOf(this.world);
    const mic = micOf(this.world);
    const self = link.connection.connectionId;
    const own = self === null ? null : link.captions.current(self);
    this.ownCaption.set(own === null ? null : { name: 'you', ...own });

    const document = this.document();
    if (document === undefined) return;
    this.wire(document);
    this.meter(document, mic.state === 'on' ? levelFraction(mic.level) : 0);
    if (!this.dirty) return;
    this.dirty = false;
    const text = panelText(linkStatus(link, '', mic.state, sessionDepth(this.world.session)));
    for (const [id, value] of Object.entries(text)) {
      document.getElementById(id)?.setProperties({ text: value });
    }
  }

  private document(): Document | undefined {
    if (!this.panel.hasComponent(PanelDocument)) return undefined;
    return this.panel.getValue(PanelDocument, 'document') as Document | undefined;
  }

  /** The microphone button, once the document exists. */
  private wire(document: Document): void {
    if (this.wired) return;
    const button = document.getElementById('mic-toggle');
    if (button === undefined) return;
    this.wired = true;
    const toggle = () => void micOf(this.world).toggle();
    button.addEventListener('click', toggle);
    this.cleanupFuncs.push(() => button.removeEventListener('click', toggle));
    document.getElementById('threshold')?.setProperties({
      positionLeft: Math.round(levelFraction(GATE.thresholdDbfs) * METER_WIDTH),
    });
  }

  private meter(document: Document, fraction: number): void {
    const width = Math.round(fraction * METER_WIDTH);
    if (width === this.shownLevel) return;
    this.shownLevel = width;
    document.getElementById('level')?.setProperties({ width });
  }
}
