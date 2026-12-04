import {
  createSystem,
  Group,
  PanelDocument,
  PanelUI,
  Quaternion,
  Vector3,
  type Entity,
} from '@iwsdk/core';
import { linkStatus, panelText } from '../room/room-status';
import { levelFraction } from '../speech/level-meter';
import { GATE } from '../speech/voice-gate';
import { sessionDepth } from './depth';
import { CaptionSprite } from './caption-sprite';
import { PalmRule } from './palm-rule';
import { htmlPanelsOf, micOf, roomLinkOf } from './room-globals';

/** The panel is 400 UIKit units (4 m) wide; this makes it 12 cm. */
const SCALE = 0.03;
/** The level meter's width in UIKit units (status.uikitml's `.meter`). */
const METER_WIDTH = 360;
/**
 * Where the panel sits in the left grip space (spec 0008), in metres. WebXR puts the back of
 * the left hand toward -X and the thumb toward -Z, so +X is out of the palm and +Z is the
 * little-finger side: beside the hand, between the hands, clear of the palm and wrist.
 */
const OFFSET = { palm: 0.03, littleFinger: 0.11 };
type Vec3 = [number, number, number];

type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
};
type Document = { getElementById(id: string): Element | undefined };

/**
 * A small status panel on the left controller or hand (spec 0001: each headset shows its
 * UUID and alignment state; spec 0005: the microphone, its level against the threshold, and
 * the user's own caption; spec 0009: the summary request). It is the user's own UI: never synced, in every room state, also
 * while the shared space is pending. It shows only while the left palm faces the user and
 * they look at it (spec 0008).
 */
export class StatusPanelSystem extends createSystem({
  panels: { required: [PanelUI, PanelDocument] },
}) {
  private panel!: Entity;
  private readonly ownCaption = new CaptionSprite(0.16);
  private dirty = true;
  private wired = false;
  private shownLevel = -1;
  private readonly palm = new PalmRule();
  /** Whether the panel shows now, and whether its button was last set to take presses. */
  private shown = false;
  private pressable: boolean | null = null;
  /** The summary button's last state: takes presses, and whether the session can show it. */
  private summary: { pressable: boolean; supported: boolean } | null = null;
  private readonly at = { hand: new Vector3(), head: new Vector3(), dir: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    const holder = new Group();
    holder.name = 'Status Panel';
    holder.scale.setScalar(SCALE);
    holder.position.set(OFFSET.palm, 0, OFFSET.littleFinger);
    holder.visible = false;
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
    this.follow();

    const document = this.document();
    if (document === undefined) return;
    this.wire(document);
    if (this.pressable !== this.shown) {
      // Pointer events reach hidden objects, so the hidden button refuses them.
      const button = document.getElementById('mic-toggle');
      button?.setProperties({ pointerEvents: this.shown ? 'auto' : 'none' });
      if (button !== undefined) this.pressable = this.shown;
    }
    this.summaryButton(document, !link.outputs.busy);
    this.meter(document, mic.state === 'on' ? levelFraction(mic.level) : 0);
    if (!this.dirty) return;
    this.dirty = false;
    const text = panelText(linkStatus(link, '', mic.state, sessionDepth(this.world.session)));
    for (const [id, value] of Object.entries(text)) {
      document.getElementById(id)?.setProperties({ text: value });
    }
  }

  /** Shows the panel facing the user while the palm rule holds (spec 0008). */
  private follow(): void {
    const holder = this.panel.object3D;
    const grip = this.world.playerSpaceEntities.gripSpaces.left.object3D;
    const head = this.world.playerSpaceEntities.head.object3D;
    if (holder === undefined || grip === undefined || head === undefined) return;
    const { hand, head: eye, dir } = this.at;
    grip.getWorldPosition(hand);
    head.getWorldPosition(eye);
    let shown = false;
    if (this.world.session !== undefined) {
      const palmNormal = dir.set(1, 0, 0).applyQuaternion(grip.getWorldQuaternion(this.turn));
      const palm = palmNormal.toArray() as Vec3;
      const forward = dir.set(0, 0, -1).applyQuaternion(head.getWorldQuaternion(this.turn));
      shown = this.palm.update({
        head: eye.toArray() as Vec3,
        headForward: forward.toArray() as Vec3,
        hand: hand.toArray() as Vec3,
        palmNormal: palm,
      });
    }
    this.shown = shown;
    holder.visible = shown;
    if (shown) holder.lookAt(eye);
  }

  private document(): Document | undefined {
    if (!this.panel.hasComponent(PanelDocument)) return undefined;
    return this.panel.getValue(PanelDocument, 'document') as Document | undefined;
  }

  /**
   * The summary button (spec 0009): takes presses while the panel shows, no summary is being
   * written and the session can draw the summary panel; dimmed otherwise. The note under it
   * says why when the session cannot.
   */
  private summaryButton(document: Document, idle: boolean): void {
    const supported = htmlPanelsOf(this.world).supportedInSession();
    const pressable = this.shown && idle && supported;
    if (this.summary?.pressable === pressable && this.summary.supported === supported) return;
    const button = document.getElementById('summary-request');
    const note = document.getElementById('summary-note');
    if (button === undefined || note === undefined) return;
    button.setProperties({
      pointerEvents: pressable ? 'auto' : 'none',
      opacity: idle && supported ? 1 : 0.4,
    });
    note.setProperties({ display: supported ? 'none' : 'flex' });
    this.summary = { pressable, supported };
  }

  /** The microphone and summary buttons, once the document exists. */
  private wire(document: Document): void {
    if (this.wired) return;
    const button = document.getElementById('mic-toggle');
    const summary = document.getElementById('summary-request');
    if (button === undefined || summary === undefined) return;
    this.wired = true;
    const toggle = () => void micOf(this.world).toggle();
    button.addEventListener('click', toggle);
    this.cleanupFuncs.push(() => button.removeEventListener('click', toggle));
    const request = () => void roomLinkOf(this.world).requestSummary();
    summary.addEventListener('click', request);
    this.cleanupFuncs.push(() => summary.removeEventListener('click', request));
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
