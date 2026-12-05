import {
  createSystem,
  Grabbed,
  Group,
  Object3D,
  OneHandGrabbable,
  PanelDocument,
  PanelUI,
  PokeInteractable,
  Quaternion,
  RayInteractable,
  Vector3,
  type Entity,
} from '@iwsdk/core';
import type { Quat, Vec3 } from '@moxia/protocol';
import { HandleStore } from '@pmndrs/handle';
import { createElement } from 'react';
import type { Texture } from 'three';
import { type HtmlContent, type PanelRender, renderInto } from '../html-panel';
import { htmlPanelsOf, roomLinkOf, summaryWindowReportOf } from './room-globals';
import { SummaryContent } from './summary-content';
import { facing, summaryPlacement } from './summary-placement';
import { SummaryScroll } from './summary-scroll';
import { SummaryView } from './summary-view';
import { PX_PER_M, WindowSize } from './window-size';

/**
 * The window's chrome in UIKit units (= CSS px, see `SCALE`), as in `summary.uikitml`:
 * padding all round, the controls' column and the gap before it, the title row and its gap.
 */
const CHROME = { padding: 16, controls: 32, gap: 12, title: 32, titleGap: 8 };
/** UIKit's unit is 1 cm; this makes one unit one CSS px of the drawn HTML. */
const SCALE = 100 / PX_PER_M;

type Listener = (event: { stopPropagation(): void }) => void;
type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: 'click' | 'pointerdown', listener: Listener): void;
  removeEventListener(type: 'click' | 'pointerdown', listener: Listener): void;
};
type Document = { getElementById(id: string): unknown };

/**
 * The user's summary window (spec 0009, design 2026-12-05): one UIKit panel shown in front
 * of the user when they ask for a summary. Its body shows the HTML content (drawn only, ADR
 * 0030) as an image of its visible part; the HTML scrolls itself (never clipped by UIKit:
 * see `HtmlContent`) and follows the text as it streams; ✕ hides it, ▲▼ scroll. It is moved by grabbing it up close (not near ✕▲▼, where a finger presses) and
 * turns to face the user on release; its bottom-right corner resizes it, which changes only
 * the content's width. Never synced: only this user sees it.
 */
export class SummaryPanelSystem extends createSystem({}) {
  private entity!: Entity;
  private holder!: Group;
  private content!: HtmlContent;
  private view!: PanelRender;
  private resize!: HandleStore<unknown>;
  /** Moved by the resize handle; its offset since the drag began sizes the window. */
  private readonly proxy = new Object3D();
  private readonly size = new WindowSize();
  private readonly scroll = new SummaryScroll();
  private readonly rendered = new SummaryContent();
  private shown = false;
  private wasBusy = false;
  private wasGrabbed = false;
  private resizing = false;
  private changed = true;
  private wired = false;
  /** What the window last laid out: `window w×h` and `content w×h`, to skip unchanged frames. */
  private laidOut = '';
  /** Where the HTML was last scrolled to, in CSS px. */
  private scrolledTo = -1;
  private readonly at = { head: new Vector3(), centre: new Vector3(), offset: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    this.holder = new Group();
    this.holder.name = 'Summary Window';
    this.holder.visible = false;
    this.holder.scale.setScalar(SCALE);
    this.holder.add(this.proxy);
    this.entity = this.world.createTransformEntity(this.holder, { persistent: true });
    this.entity.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/summary.uikitml` });
    // The mouse outside mixed reality; in it, the finger presses ✕▲▼ and the hand grabs.
    this.entity.addComponent(RayInteractable);
    this.entity.addComponent(PokeInteractable);
    this.entity.addComponent(OneHandGrabbable, { translate: true, rotate: false });

    this.content = htmlPanelsOf(this.world).create({ className: 'rounded-xl bg-card' });
    this.view = renderInto(this.content, null);
    this.resize = new HandleStore(this.proxy, () => ({
      rotate: false,
      scale: false,
      translate: true,
      multitouch: false,
    }));

    const link = roomLinkOf(this.world);
    this.cleanupFuncs.push(link.onChange(() => (this.changed = true)));
    this.cleanupFuncs.push(() => {
      this.view.unmount();
      this.content.dispose();
    });
  }

  update(_delta: number, time: number): void {
    const document = this.document();
    if (document !== undefined) this.wire(document);
    if (this.changed) {
      this.changed = false;
      this.refresh();
    }
    if (this.shown && document !== undefined) {
      this.followGrab();
      this.followResize(time);
      this.layout(document);
    }
    this.report();
  }

  private document(): Document | undefined {
    if (!this.entity.hasComponent(PanelDocument)) return undefined;
    return this.entity.getValue(PanelDocument, 'document') as Document | undefined;
  }

  private element<T = Element>(document: Document, id: string): T {
    const element = document.getElementById(id);
    if (element === undefined || element === null) throw new Error(`summary.uikitml: no #${id}`);
    return element as T;
  }

  /** Once the document exists: the texture, the buttons, the resize handle, who takes touch. */
  private wire(document: Document): void {
    if (this.wired) return;
    this.wired = true;
    this.element(document, 'image').setProperties({
      src: this.content.texture as Texture,
      keepAspectRatio: false,
    });
    // A finger near ✕▲▼ presses; anywhere else on the window it does nothing, so the hand
    // grabs. The resize handle is grabbed too, never touched.
    this.element(document, 'window').setProperties({
      anchorX: 'left',
      anchorY: 'top',
      pointerEventsType: { deny: 'touch' },
    });
    const controls = this.element(document, 'controls');
    controls.setProperties({ pointerEventsType: 'all' });
    // A press must not reach the window's grab handle (GrabSystem binds it to the window's
    // object and takes any pointer but the ray): it would hold the window on the fingertip,
    // which then never leaves the button, so the press never ends.
    const keepPress: Listener = (event) => event.stopPropagation();
    controls.addEventListener('pointerdown', keepPress);
    this.cleanupFuncs.push(() => controls.removeEventListener('pointerdown', keepPress));
    this.on(document, 'close', () => this.hide());
    this.on(document, 'up', () => this.scroll.up());
    this.on(document, 'down', () => this.scroll.down());
    const unbind = this.resize.bind(this.element<Object3D>(document, 'resize'));
    this.cleanupFuncs.push(unbind);
    this.setInteractive(document, this.shown);
  }

  private on(document: Document, id: string, run: () => void): void {
    const element = this.element(document, id);
    element.addEventListener('click', run);
    this.cleanupFuncs.push(() => element.removeEventListener('click', run));
  }

  /**
   * Shows the window on a new request, and renders the latest output while it shows, only
   * when that changed. A hidden window holds no content, so nothing hidden is in the DOM.
   */
  private refresh(): void {
    const { outputs } = roomLinkOf(this.world);
    if (outputs.busy && !this.wasBusy) this.show();
    this.wasBusy = outputs.busy;
    const next = this.rendered.next({ shown: this.shown, output: outputs.latest });
    if (next === null) return;
    this.view.update(next.shown ? createElement(SummaryView, { output: next.output }) : null);
    // The browser repaints changed drawables; asking costs nothing where it already will.
    htmlPanelsOf(this.world).host.requestPaint();
  }

  private show(): void {
    const camera = this.world.camera;
    const head = camera.getWorldPosition(this.at.head).toArray() as Vec3;
    const quaternion = camera.getWorldQuaternion(this.turn).toArray() as Quat;
    const placed = summaryPlacement({ position: head, quaternion });
    this.holder.quaternion.fromArray(placed.quaternion);
    this.placeCentre(new Vector3(...placed.position));
    this.scroll.follow();
    this.shown = true;
    this.holder.visible = true;
    this.laidOut = '';
    this.scrolledTo = -1;
    const document = this.document();
    if (document !== undefined) this.setInteractive(document, true);
  }

  private hide(): void {
    this.resize.cancel();
    this.shown = false;
    this.holder.visible = false;
    const document = this.document();
    if (document !== undefined) this.setInteractive(document, false);
    this.changed = true;
  }

  /** A hidden window refuses every pointer (pointers reach hidden objects). */
  private setInteractive(document: Document, on: boolean): void {
    const value = on ? 'auto' : 'none';
    for (const id of ['window', 'close', 'up', 'down', 'resize']) {
      this.element(document, id).setProperties({ pointerEvents: value });
    }
  }

  /** Turns the window to face the user when the hand lets go of it. */
  private followGrab(): void {
    const grabbed = this.entity.hasComponent(Grabbed);
    if (this.wasGrabbed && !grabbed) {
      const centre = this.centre(this.at.centre);
      const head = this.world.camera.getWorldPosition(this.at.head).toArray() as Vec3;
      this.holder.quaternion.fromArray(facing(centre.toArray() as Vec3, head));
      this.placeCentre(centre);
    }
    this.wasGrabbed = grabbed;
  }

  /** The resize handle's movement since its drag began, in the window's plane, sizes it. */
  private followResize(time: number): void {
    this.resize.update(time);
    const dragging = this.resize.inputState.size > 0;
    if (!dragging) {
      this.proxy.position.set(0, 0, 0);
    } else {
      if (!this.resizing) this.size.begin();
      // The proxy is a child of the scaled holder: one of its units is SCALE metres.
      this.size.resizeTo(this.proxy.position.x * SCALE, this.proxy.position.y * SCALE);
    }
    this.resizing = dragging;
  }

  /**
   * Sizes the window from `size`, the HTML's visible part to the window's body (the image
   * shows exactly that part, unclipped), and scrolls the HTML from its height, when any changed.
   */
  private layout(document: Document): void {
    const windowPx = { width: this.size.widthM * PX_PER_M, height: this.size.heightM * PX_PER_M };
    const contentWidth = Math.round(
      windowPx.width - CHROME.padding * 2 - CHROME.gap - CHROME.controls,
    );
    const viewHeight = Math.round(
      windowPx.height - CHROME.padding * 2 - CHROME.title - CHROME.titleGap,
    );
    this.content.setSize(contentWidth, viewHeight);
    const laid = this.content.layoutSize();
    const key = `${windowPx.width}x${windowPx.height} ${laid.width}x${laid.height}`;
    this.scroll.layout(this.content.contentHeight(), laid.height);
    if (key !== this.laidOut) {
      this.laidOut = key;
      this.element(document, 'window').setProperties(windowPx);
      this.element(document, 'image').setProperties({ width: laid.width, height: laid.height });
    }
    if (this.scrolledTo !== this.scroll.position) {
      this.scrolledTo = this.scroll.position;
      this.content.scrollTo(this.scroll.position);
      htmlPanelsOf(this.world).host.requestPaint();
    }
    this.element(document, 'up').setProperties({
      opacity: this.scroll.canUp ? 1 : 0.35,
      pointerEvents: this.scroll.canUp ? 'auto' : 'none',
    });
    this.element(document, 'down').setProperties({
      opacity: this.scroll.canDown ? 1 : 0.35,
      pointerEvents: this.scroll.canDown ? 'auto' : 'none',
    });
  }

  /** The window's centre in the world (the holder is its top-left corner). */
  private centre(target: Vector3): Vector3 {
    this.holder.updateWorldMatrix(true, false);
    const offset = this.at.offset.set(this.size.widthM / 2, -this.size.heightM / 2, 0);
    return target.copy(offset.applyQuaternion(this.holder.quaternion)).add(this.holder.position);
  }

  /** Puts the window's centre at `centre`, keeping its turn. */
  private placeCentre(centre: Vector3): void {
    const offset = this.at.offset.set(-this.size.widthM / 2, this.size.heightM / 2, 0);
    this.holder.position.copy(offset.applyQuaternion(this.holder.quaternion)).add(centre);
  }

  /** Where the window is, for the page's status text. */
  private report(): void {
    const report = summaryWindowReportOf(this.world);
    if (!this.shown) {
      report.set(null);
      return;
    }
    const centre = this.centre(this.at.centre);
    report.set({
      position: centre.toArray() as Vec3,
      widthM: this.size.widthM,
      heightM: this.size.heightM,
    });
  }
}
