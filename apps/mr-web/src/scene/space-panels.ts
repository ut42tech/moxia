import {
  createSystem,
  Group,
  Object3D,
  OneHandGrabbable,
  PanelDocument,
  PanelUI,
  PokeInteractable,
  Vector3,
  type Entity,
  type World,
} from '@iwsdk/core';
import {
  PANEL_WIDTH,
  PANEL_WIDTH_LIMITS,
  type ItemState,
  type Pose,
  type Vec3,
} from '@moxia/protocol';
import { HandleStore } from '@pmndrs/handle';
import { createElement } from 'react';
import type { Texture } from 'three';
import { type HtmlContent, type PanelRender, renderInto } from '../html-panel';
import { ItemMover } from '../room/item-mover';
import type { PanelState } from '../room/panels';
import type { PanelStatus } from '../room/room-status';
import { grabFirstOf, htmlPanelsOf, imagesOf, roomLinkOf, windowReportOf } from './room-globals';
import { SharedPicture } from './shared-picture';
import { UI } from './ui-strings';
import { UIKIT_FONT } from './uikit-fonts';
import { facing } from './window-placement';
import { PX_PER_M } from './window-size';
import { addBackPlate } from './back-plate';

/** UIKit's unit is 1 cm; this makes one unit one CSS px of the drawn HTML, as the window. */
const SCALE = 100 / PX_PER_M;
/** The frame's padding round the content, in UIKit units (`.frame`). */
const PADDING = 12;
/**
 * The drawn HTML's width in CSS px: a panel's first width less the padding. A panel resized
 * shows the same drawing larger or smaller (a picture needs no new layout).
 */
const CONTENT_WIDTH = Math.round(PANEL_WIDTH * PX_PER_M) - PADDING * 2;
const BAR = { rest: 10, near: 16 };
const clamp = (n: number) => Math.min(PANEL_WIDTH_LIMITS.max, Math.max(PANEL_WIDTH_LIMITS.min, n));

type Listener = (event: { stopPropagation(): void }) => void;
type EventType = 'click' | 'pointerdown' | 'pointerenter' | 'pointerleave';
type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: EventType, listener: Listener): void;
  removeEventListener(type: EventType, listener: Listener): void;
};
type Document = { getElementById(id: string): unknown };

/**
 * The pictures shared into the room (spec 0011), each a panel in the space that everyone in
 * the room sees: a UIKit frame around its drawn HTML (the picture), who shared it and a
 * Delete button that asks first above it, and a bar under it to grab and move it. The room decides
 * who holds a panel; while this client holds one, its moves are sent, and otherwise each
 * panel follows the room. Hidden while the shared space is pending.
 */
export class SpacePanelsSystem extends createSystem({}) {
  private readonly panels = new Map<string, SpacePanel>();

  init(): void {
    const link = roomLinkOf(this.world);
    this.cleanupFuncs.push(
      link.connection.onItem(({ type: _type, ...state }) =>
        this.panels.get(state.itemId)?.roomSaid(state),
      ),
    );
    this.cleanupFuncs.push(() => {
      for (const panel of this.panels.values()) panel.dispose();
      this.panels.clear();
    });
  }

  update(_delta: number, time: number): void {
    const link = roomLinkOf(this.world);
    const states = link.panels.all;
    const present = new Set(states.map((s) => s.itemId));
    for (const [id, panel] of this.panels) {
      if (present.has(id)) continue;
      panel.dispose();
      this.panels.delete(id);
    }
    for (const state of states) {
      let panel = this.panels.get(state.itemId);
      if (panel === undefined) {
        panel = new SpacePanel(this.world, state);
        this.panels.set(state.itemId, panel);
      }
      panel.update(state, time, link.visible);
    }
    const shown = link.visible ? [...this.panels.values()].flatMap((p) => p.status() ?? []) : [];
    windowReportOf(this.world).setPanels(shown);
  }
}

/** One shared panel in the space. */
class SpacePanel {
  private readonly holder = new Group();
  private readonly entity: Entity;
  private readonly content: HtmlContent;
  private readonly view: PanelRender;
  private readonly mover: ItemMover;
  private readonly move: HandleStore<unknown>;
  /** Moved by a hand on the bar, in the world; its offset since the grab began moves the panel. */
  private readonly moveProxy = new Object3D();
  private readonly moveFrom = new Vector3();
  private readonly resize: HandleStore<unknown>;
  /** Moved by a hand on the resize arc, in the world; its offset since the grab sizes it. */
  private readonly resizeProxy = new Object3D();
  private readonly resizeFrom = { width: 0, centre: new Vector3() };
  private readonly axis = { right: new Vector3(), up: new Vector3(), offset: new Vector3() };
  private resizing = false;
  /** The width shown, in metres: the room's, or this client's while it resizes. */
  private widthM: number;
  /** The width the frame was last laid out at. */
  private laidOutAt = 0;
  private readonly head = new Vector3();
  private readonly cleanups: (() => void)[] = [];
  private wired = false;
  private moving = false;
  /** Show the room's pose; false while this client moves it, until the room confirms. */
  private followRoom = true;
  private confirming = false;
  private interactive: boolean | null = null;
  private supported: boolean | null = null;

  constructor(
    private readonly world: World,
    private readonly state: PanelState,
  ) {
    const { itemId, content } = state;
    this.holder.name = `Shared Panel ${itemId}`;
    this.holder.scale.setScalar(SCALE);
    this.holder.visible = false;
    this.entity = world.createTransformEntity(this.holder, { persistent: true });
    this.entity.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/panel.uikitml` });
    // A finger presses Delete and the confirmation; the hand grabs the bar. The grab
    // component only lets the grab pointer find the panel; the bar's handle moves it.
    this.entity.addComponent(PokeInteractable);
    this.entity.addComponent(OneHandGrabbable, { translate: true, rotate: false });

    const images = imagesOf(world);
    this.widthM = content.width;
    this.content = htmlPanelsOf(world).create({ className: 'rounded-xl bg-card' });
    this.content.setSize(CONTENT_WIDTH, Math.round(CONTENT_WIDTH / content.aspect));
    this.view = renderInto(
      this.content,
      createElement(SharedPicture, {
        imageId: content.imageId,
        aspect: content.aspect,
        width: CONTENT_WIDTH,
        url: (imageId: string) => images.url(imageId),
      }),
    );
    const link = roomLinkOf(world);
    this.mover = new ItemMover(
      (msg) => link.connection.send(msg),
      () => link.connection.connectionId,
      itemId,
    );
    this.move = new HandleStore(this.moveProxy, () => ({
      rotate: false as const,
      scale: false as const,
      translate: true as const,
      multitouch: false,
    }));
    this.resize = new HandleStore(this.resizeProxy, () => ({
      rotate: false as const,
      scale: false as const,
      translate: true as const,
      multitouch: false,
    }));
    world.scene.add(this.moveProxy, this.resizeProxy);
    this.place(state);
  }

  update(state: PanelState, time: number, visible: boolean): void {
    const document = this.document();
    if (document !== undefined) {
      this.wire(document);
      this.setInteractive(document, visible);
      this.showSupport(document, htmlPanelsOf(this.world).supportedInSession());
    }
    this.holder.visible = visible;
    if (!visible) {
      this.move.cancel();
      this.resize.cancel();
      return;
    }
    this.followMove(time);
    this.followResize(time);
    if (!this.moving && !this.resizing && this.followRoom) {
      this.place(state);
      this.widthM = state.content.width;
    }
    if (document !== undefined && this.wired) this.layOut(document);
  }

  /** The room's answer for this panel (a grab, a move, a release). */
  roomSaid(state: ItemState): void {
    const answer = this.mover.itemChanged(state);
    if (answer === 'ignore') return;
    this.followRoom = answer !== 'mine';
    if (answer === 'refused') {
      this.move.cancel();
      this.resize.cancel();
    }
  }

  /** Where it and its controls are in the room, as drawn; null until its document exists. */
  status(): PanelStatus | null {
    const document = this.document();
    if (document === undefined || !this.wired) return null;
    const at = (id: string) =>
      (this.element(document, id) as unknown as Object3D).getWorldPosition(this.head).toArray();
    return {
      itemId: this.state.itemId,
      position: this.holder.position.toArray(),
      delete: at('delete'),
      confirmDelete: at('confirm-delete'),
      cancel: at('cancel'),
      bar: at('bar'),
      resize: at('resize'),
      width: this.widthM,
      confirming: this.confirming,
    };
  }

  dispose(): void {
    this.move.cancel();
    this.resize.cancel();
    this.resizeProxy.removeFromParent();
    for (const cleanup of this.cleanups) cleanup();
    this.view.unmount();
    this.content.dispose();
    this.moveProxy.removeFromParent();
    this.entity.dispose();
  }

  private document(): Document | undefined {
    if (!this.entity.hasComponent(PanelDocument)) return undefined;
    return this.entity.getValue(PanelDocument, 'document') as Document | undefined;
  }

  private element(document: Document, id: string): Element {
    const element = document.getElementById(id);
    if (element === undefined || element === null) throw new Error(`panel.uikitml: no #${id}`);
    return element as Element;
  }

  private listen(element: Element, type: EventType, listener: Listener): void {
    element.addEventListener(type, listener);
    this.cleanups.push(() => element.removeEventListener(type, listener));
  }

  /** Once the document exists: the texture, texts, and which part takes which pointer. */
  private wire(document: Document): void {
    if (this.wired) return;
    this.wired = true;
    this.element(document, 'image').setProperties({
      src: this.content.texture as Texture,
      keepAspectRatio: false,
    });
    this.element(document, 'root').setProperties({ ...UIKIT_FONT });
    this.layOut(document);
    for (const [id, text] of Object.entries({
      'shared-by-label': UI.sharedBy(this.state.content.sharedBy),
      'delete-label': UI.delete,
      'confirm-delete-label': UI.delete,
      'cancel-label': UI.cancel,
      question: UI.confirmDelete,
      note: UI.needsFlag,
    })) {
      this.element(document, id).setProperties({ text });
    }
    // As the window: nothing takes a touch or a grab by default, the buttons take a finger,
    // the bar only a grab, and no press reaches GrabSystem's handle on the panel's object.
    const root = this.element(document, 'root');
    this.cleanups.push(
      addBackPlate(
        this.element(document, 'root') as unknown as Object3D,
        this.element(document, 'frame'),
      ),
    );
    root.setProperties({ pointerEventsType: { deny: ['touch', 'grab'] } });
    for (const id of this.buttons()) {
      this.element(document, id).setProperties({ pointerEventsType: { deny: 'grab' } });
    }
    const bar = this.element(document, 'bar');
    bar.setProperties({ pointerEventsType: { deny: 'touch' } });
    const resize = this.element(document, 'resize');
    resize.setProperties({ pointerEventsType: { deny: 'touch' } });
    this.listen(root, 'pointerdown', (event) => event.stopPropagation());
    this.listen(this.element(document, 'delete'), 'click', () => this.confirm(document, true));
    this.listen(this.element(document, 'cancel'), 'click', () => this.confirm(document, false));
    this.listen(this.element(document, 'confirm-delete'), 'click', () => {
      this.confirm(document, false);
      imagesOf(this.world).deletePanel(this.state.itemId);
    });
    const mark = this.element(document, 'bar-mark');
    this.listen(bar, 'pointerenter', () => mark.setProperties({ height: BAR.near }));
    this.listen(bar, 'pointerleave', () => mark.setProperties({ height: BAR.rest }));
    for (const handle of [bar, resize]) {
      this.cleanups.push(grabFirstOf(this.world).add(handle as unknown as Object3D));
    }
    this.cleanups.push(this.move.bind(bar as unknown as Object3D));
    this.cleanups.push(this.resize.bind(resize as unknown as Object3D));
  }

  /** The frame, the picture, the top row and the confirmation at `widthM`, when it changed. */
  private layOut(document: Document): void {
    if (this.laidOutAt === this.widthM) return;
    this.laidOutAt = this.widthM;
    const outer = Math.round(this.widthM * PX_PER_M);
    const inner = outer - PADDING * 2;
    const height = Math.round(inner / this.state.content.aspect);
    this.element(document, 'image').setProperties({ width: inner, height });
    this.element(document, 'frame').setProperties({ width: outer, height: height + PADDING * 2 });
    this.element(document, 'top').setProperties({ width: outer });
    this.element(document, 'confirm').setProperties({
      width: outer - 4,
      height: height + PADDING * 2 - 4,
    });
  }

  private buttons(): string[] {
    return ['delete', 'confirm-delete', 'cancel'];
  }

  /**
   * Shows or hides the confirmation card over the dimmed frame. The content is hidden while
   * it shows, so nothing draws over the card.
   */
  private confirm(document: Document, on: boolean): void {
    this.confirming = on;
    this.element(document, 'confirm').setProperties({ display: on ? 'flex' : 'none' });
    this.element(document, 'delete').setProperties({ pointerEvents: on ? 'none' : 'auto' });
    this.showContent(document);
  }

  /** A hidden panel refuses every pointer (pointers reach hidden objects). */
  private setInteractive(document: Document, on: boolean): void {
    if (this.interactive === on) return;
    this.interactive = on;
    const value = on ? 'auto' : 'none';
    for (const id of ['root', 'bar', 'resize', 'confirm-delete', 'cancel']) {
      this.element(document, id).setProperties({ pointerEvents: value });
    }
    this.element(document, 'delete').setProperties({
      pointerEvents: on && !this.confirming ? 'auto' : 'none',
    });
  }

  /** Without `html-in-canvas` the frame says why its content is missing. */
  private showSupport(document: Document, supported: boolean): void {
    if (this.supported === supported) return;
    this.supported = supported;
    this.showContent(document);
  }

  /** The content, or the note saying why it is missing; neither while confirming. */
  private showContent(document: Document): void {
    const supported = this.supported === true;
    const shown = (on: boolean) => ({ display: on && !this.confirming ? 'flex' : 'none' });
    this.element(document, 'image').setProperties(shown(supported));
    this.element(document, 'note').setProperties(shown(!supported));
  }

  /**
   * The bar's movement since its grab began moves the panel, which keeps facing the one who
   * moves it; the room is told where it is (one holder at a time, decided by the room).
   */
  private followMove(time: number): void {
    this.move.update(time);
    const moving = this.move.inputState.size > 0;
    if (moving && !this.moving) {
      this.moveFrom.copy(this.holder.position);
      this.followRoom = false;
      this.mover.grabbed();
    }
    if (moving) {
      this.holder.position.copy(this.moveFrom).add(this.moveProxy.position);
      const head = this.world.camera.getWorldPosition(this.head).toArray() as Vec3;
      this.holder.quaternion.fromArray(facing(this.holder.position.toArray() as Vec3, head));
      this.mover.moved(this.pose(), time * 1000);
    } else {
      this.moveProxy.position.set(0, 0, 0);
      if (this.moving) this.mover.released(this.pose());
    }
    this.moving = moving;
  }

  /**
   * The resize arc's movement since its grab began sizes the panel, keeping its top-left
   * corner where it was (so the corner stays under the hand); the height follows the
   * picture. The room hears the size with the centre (one holder at a time).
   */
  private followResize(time: number): void {
    this.resize.update(time);
    const resizing = this.resize.inputState.size > 0 && !this.moving;
    const { right, up, offset } = this.axis;
    if (resizing && !this.resizing) {
      this.resizeFrom.width = this.widthM;
      this.resizeFrom.centre.copy(this.holder.position);
      this.followRoom = false;
      this.mover.grabbed();
    }
    if (resizing) {
      right.set(1, 0, 0).applyQuaternion(this.holder.quaternion);
      up.set(0, 1, 0).applyQuaternion(this.holder.quaternion);
      const width = clamp(this.resizeFrom.width + this.resizeProxy.position.dot(right));
      const grown = width - this.resizeFrom.width;
      const aspect = this.state.content.aspect;
      // The top-left corner stays: the centre moves half the growth right and down.
      offset
        .copy(right)
        .multiplyScalar(grown / 2)
        .addScaledVector(up, -grown / aspect / 2);
      this.holder.position.copy(this.resizeFrom.centre).add(offset);
      this.widthM = width;
      this.mover.moved(this.pose(), time * 1000, width);
    } else {
      this.resizeProxy.position.set(0, 0, 0);
      if (this.resizing) this.mover.released(this.pose(), this.widthM);
    }
    this.resizing = resizing;
  }

  /** The panel's centre and turn (the root is anchored at its centre). */
  private pose(): Pose {
    return {
      position: this.holder.position.toArray() as Vec3,
      quaternion: this.holder.quaternion.toArray() as Pose['quaternion'],
    };
  }

  private place({ position, quaternion }: Pose): void {
    this.holder.position.fromArray(position);
    this.holder.quaternion.fromArray(quaternion);
  }
}
