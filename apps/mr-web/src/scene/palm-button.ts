import {
  createSystem,
  Group,
  PanelDocument,
  PanelUI,
  PokeInteractable,
  Quaternion,
  Vector3,
  type Entity,
} from '@iwsdk/core';
import { PalmRule } from './palm-rule';
import { windowRecallOf, windowReportOf } from './room-globals';
import { UIKIT_FONT } from './uikit-fonts';

/** The button is 300 UIKit units (3 m) wide in `palm.uikitml`; this makes it 9 cm. */
const SCALE = 0.03;
/**
 * Where the button sits in the left grip space (spec 0010), in metres. WebXR puts the back of
 * the left hand toward -X and the thumb toward -Z, so +X is out of the palm and +Z is the
 * little-finger side: beside the hand, between the hands, clear of the palm and wrist (where
 * the headset's own palm menu is, and where a finger would hide the hand from tracking).
 */
const OFFSET = { palm: 0.03, littleFinger: 0.12 };
type Vec3 = [number, number, number];

type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: 'click', listener: () => void): void;
  removeEventListener(type: 'click', listener: () => void): void;
};
type Document = { getElementById(id: string): Element | undefined };

/**
 * The palm's button (spec 0010): while the left palm faces the user and they look at it, one
 * large "Bring here" button shows beside the hand, facing them; a fingertip pressing it brings
 * the user window back in front of them. It is the only thing on the palm, which is otherwise
 * kept for talking to the agent. Never synced: only this user sees it.
 */
export class PalmButtonSystem extends createSystem({}) {
  private panel!: Entity;
  private readonly rule = new PalmRule();
  private shown = false;
  /** Whether the button was last set to take presses (pointers reach hidden objects). */
  private pressable: boolean | null = null;
  private wired = false;
  private readonly at = { hand: new Vector3(), head: new Vector3(), dir: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    const holder = new Group();
    holder.name = 'Palm Button';
    holder.scale.setScalar(SCALE);
    holder.position.set(OFFSET.palm, 0, OFFSET.littleFinger);
    holder.visible = false;
    this.panel = this.world.createTransformEntity(holder, {
      parent: this.world.playerSpaceEntities.gripSpaces.left,
      persistent: true,
    });
    this.panel.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/palm.uikitml` });
    // A fingertip (or a controller's tip) presses it; no rays (ADR 0029).
    this.panel.addComponent(PokeInteractable);
  }

  update(): void {
    this.follow();
    const document = this.document();
    if (document === undefined) return;
    this.wire(document);
    if (this.pressable !== this.shown) {
      const button = document.getElementById('bring');
      button?.setProperties({ pointerEvents: this.shown ? 'auto' : 'none' });
      if (button !== undefined) this.pressable = this.shown;
    }
  }

  /** Shows the button facing the user while the palm rule holds. */
  private follow(): void {
    const holder = this.panel.object3D;
    const grip = this.world.playerSpaceEntities.gripSpaces.left.object3D;
    const head = this.world.playerSpaceEntities.head.object3D;
    if (holder === undefined || grip === undefined || head === undefined) return;
    const { hand, head: eye, dir } = this.at;
    grip.getWorldPosition(hand);
    head.getWorldPosition(eye);
    let shown = false;
    if (this.world.renderer.xr.isPresenting) {
      const palm = dir.set(1, 0, 0).applyQuaternion(grip.getWorldQuaternion(this.turn));
      const palmNormal = palm.toArray() as Vec3;
      const forward = dir.set(0, 0, -1).applyQuaternion(head.getWorldQuaternion(this.turn));
      shown = this.rule.update({
        head: eye.toArray() as Vec3,
        headForward: forward.toArray() as Vec3,
        hand: hand.toArray() as Vec3,
        palmNormal,
      });
    }
    this.shown = shown;
    holder.visible = shown;
    if (shown) holder.lookAt(eye);
    windowReportOf(this.world).setPalm(shown ? holder.getWorldPosition(hand).toArray() : null);
  }

  private document(): Document | undefined {
    if (!this.panel.hasComponent(PanelDocument)) return undefined;
    return this.panel.getValue(PanelDocument, 'document') as Document | undefined;
  }

  private wire(document: Document): void {
    if (this.wired) return;
    const button = document.getElementById('bring');
    if (button === undefined) return;
    this.wired = true;
    document.getElementById('root')?.setProperties({ ...UIKIT_FONT });
    const bring = () => windowRecallOf(this.world).request();
    button.addEventListener('click', bring);
    this.cleanupFuncs.push(() => button.removeEventListener('click', bring));
  }
}
