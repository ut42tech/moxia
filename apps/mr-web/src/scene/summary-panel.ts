import {
  createSystem,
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
import { GrabFirst } from './pointers';
import { htmlPanelsOf, roomLinkOf, summaryWindowReportOf } from './room-globals';
import { SummaryContent } from './summary-content';
import { facing, summaryPlacement } from './summary-placement';
import { SummaryScroll } from './summary-scroll';
import { SummaryView } from './summary-view';
import { PX_PER_M, WindowSize } from './window-size';

/**
 * The window's chrome in UIKit units (= CSS px, see `SCALE`), as in `summary.uikitml`:
 * padding all round, the title row and its gap.
 */
const CHROME = { padding: 16, title: 32, titleGap: 8 };
/** The move bar's mark: its height at rest and with a hand near, in UIKit units. */
const BAR = { rest: 10, near: 16 };
/** UIKit's unit is 1 cm; this makes one unit one CSS px of the drawn HTML. */
const SCALE = 100 / PX_PER_M;

type Listener = (event: { stopPropagation(): void }) => void;
type EventType = 'click' | 'pointerdown' | 'pointerenter' | 'pointerleave';
type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: EventType, listener: Listener): void;
  removeEventListener(type: EventType, listener: Listener): void;
};
type Document = { getElementById(id: string): unknown };

/**
 * The user's summary window (spec 0009, design 2026-12-05): one UIKit panel shown in front
 * of the user when they ask for a summary. Its body shows the HTML content (drawn only, ADR
 * 0030) as an image of its visible part; the HTML scrolls itself (never clipped by UIKit:
 * see `HtmlContent`), follows the text as it streams, and scrolls when a finger drags it.
 * As Horizon OS's windows: the bar under it is grabbed to move it (it turns to face the user
 * on release), ✕ beside the bar hides it, and an arc outside its bottom-right corner is
 * grabbed to resize it. The window itself is not grabbed. Never synced: only this user sees it.
 */
export class SummaryPanelSystem extends createSystem({}) {
  private entity!: Entity;
  private holder!: Group;
  private content!: HtmlContent;
  private view!: PanelRender;
  private resize!: HandleStore<unknown>;
  private drag!: HandleStore<unknown>;
  private move!: HandleStore<unknown>;
  /** Moved by the resize handle; its offset since the drag began sizes the window. */
  private readonly proxy = new Object3D();
  /** Moved by a finger on the text; its offset since the drag began scrolls it. */
  private readonly dragProxy = new Object3D();
  /**
   * Moved by a hand on the bar, in the world (not in the window, which it moves); its offset
   * since the grab began moves the window's centre.
   */
  private readonly moveProxy = new Object3D();
  private readonly moveFrom = new Vector3();
  private readonly grabFirst = new GrabFirst();
  private readonly size = new WindowSize();
  private readonly scroll = new SummaryScroll();
  private readonly rendered = new SummaryContent();
  private shown = false;
  private wasBusy = false;
  private moving = false;
  private resizing = false;
  private dragging = false;
  private changed = true;
  private wired = false;
  /** What the window last laid out: `window w×h` and `content w×h`, to skip unchanged frames. */
  private laidOut = '';
  /** The scroll marker as last set. */
  private thumbShown = '';
  /** Where the HTML was last scrolled to, in CSS px. */
  private scrolledTo = -1;
  private readonly at = { head: new Vector3(), centre: new Vector3(), offset: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    this.holder = new Group();
    this.holder.name = 'Summary Window';
    this.holder.visible = false;
    this.holder.scale.setScalar(SCALE);
    this.holder.add(this.proxy, this.dragProxy);
    this.entity = this.world.createTransformEntity(this.holder, { persistent: true });
    this.entity.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/summary.uikitml` });
    // The mouse outside mixed reality; in it, a finger presses ✕ and drags the text, and the
    // hand grabs the bar and the resize arc. The grab component only lets the grab pointer
    // find the window; the bar's own handle moves it, so it can turn while it moves.
    this.entity.addComponent(RayInteractable);
    this.entity.addComponent(PokeInteractable);
    this.entity.addComponent(OneHandGrabbable, { translate: true, rotate: false });

    this.content = htmlPanelsOf(this.world).create({ className: 'rounded-xl bg-card' });
    this.view = renderInto(this.content, null);
    const proxyOptions = () => ({
      rotate: false as const,
      scale: false as const,
      translate: true as const,
      multitouch: false,
    });
    this.resize = new HandleStore(this.proxy, proxyOptions);
    this.drag = new HandleStore(this.dragProxy, proxyOptions);
    this.move = new HandleStore(this.moveProxy, proxyOptions);
    this.world.scene.add(this.moveProxy);
    this.cleanupFuncs.push(() => this.moveProxy.removeFromParent());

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
      this.followMove(time);
      this.followResize(time);
      this.followDrag(time);
      this.layout(document);
    }
    if (this.world.renderer.xr.isPresenting) this.grabFirst.update(this.input);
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

  /** Once the document exists: the texture, the controls, and which part takes which pointer. */
  private wire(document: Document): void {
    if (this.wired) return;
    this.wired = true;
    this.element(document, 'image').setProperties({
      src: this.content.texture as Texture,
      keepAspectRatio: false,
    });
    // Who takes what (inherited, own value first). By default nothing takes touch or grab:
    // the frame, the title and the gaps around the bar are never pressed or grabbed. The text
    // takes a finger (to drag it); the bar and the resize arc take only a grab; ✕ takes both.
    const root = this.element(document, 'root');
    root.setProperties({
      anchorX: 'left',
      anchorY: 'top',
      pointerEventsType: { deny: ['touch', 'grab'] },
    });
    this.element(document, 'body').setProperties({ pointerEventsType: { deny: 'grab' } });
    this.element(document, 'bar').setProperties({ pointerEventsType: { deny: 'touch' } });
    this.element(document, 'resize').setProperties({ pointerEventsType: { deny: 'touch' } });
    this.element(document, 'close').setProperties({ pointerEventsType: 'all' });
    // No press reaches GrabSystem's handle on the window's object, which takes any pointer
    // but the ray and would hold the window on it: on a fingertip it never lets go, since the
    // window follows the finger. The grab component is there only so the grab pointer finds
    // the window; the bar's own handle moves it.
    this.listen(root, 'pointerdown', (event) => event.stopPropagation());
    this.on(document, 'close', () => this.hide());
    // A hand near the bar: its mark thickens, as Horizon OS's does.
    const mark = this.element(document, 'bar-mark');
    const bar = this.element(document, 'bar');
    this.listen(bar, 'pointerenter', () => mark.setProperties({ height: BAR.near }));
    this.listen(bar, 'pointerleave', () => mark.setProperties({ height: BAR.rest }));
    // Near the bar and the arc a pinch grabs, even though the text a finger takes is close.
    for (const id of ['bar', 'resize']) {
      this.cleanupFuncs.push(this.grabFirst.add(this.element<Object3D>(document, id)));
    }
    this.cleanupFuncs.push(this.resize.bind(this.element<Object3D>(document, 'resize')));
    this.cleanupFuncs.push(this.drag.bind(this.element<Object3D>(document, 'body')));
    this.cleanupFuncs.push(this.move.bind(this.element<Object3D>(document, 'bar')));
    this.setInteractive(document, this.shown);
  }

  private listen(element: Element, type: EventType, listener: Listener): void {
    element.addEventListener(type, listener);
    this.cleanupFuncs.push(() => element.removeEventListener(type, listener));
  }

  private on(document: Document, id: string, run: () => void): void {
    this.listen(this.element(document, id), 'click', run);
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
    this.thumbShown = '';
    this.scrolledTo = -1;
    const document = this.document();
    if (document !== undefined) this.setInteractive(document, true);
  }

  private hide(): void {
    this.resize.cancel();
    this.drag.cancel();
    this.move.cancel();
    this.shown = false;
    this.holder.visible = false;
    const document = this.document();
    if (document !== undefined) this.setInteractive(document, false);
    this.changed = true;
  }

  /** A hidden window refuses every pointer (pointers reach hidden objects). */
  private setInteractive(document: Document, on: boolean): void {
    const value = on ? 'auto' : 'none';
    for (const id of ['root', 'window', 'body', 'bar', 'close', 'resize']) {
      this.element(document, id).setProperties({ pointerEvents: value });
    }
  }

  /**
   * The bar's movement since its grab began moves the window's centre, and the window keeps
   * turning to face the user while it moves (not only when let go).
   */
  private followMove(time: number): void {
    this.move.update(time);
    const moving = this.move.inputState.size > 0;
    if (!moving) {
      this.moveProxy.position.set(0, 0, 0);
    } else {
      if (!this.moving) this.centre(this.moveFrom);
      const centre = this.at.centre.copy(this.moveFrom).add(this.moveProxy.position);
      const head = this.world.camera.getWorldPosition(this.at.head).toArray() as Vec3;
      this.holder.quaternion.fromArray(facing(centre.toArray() as Vec3, head));
      this.placeCentre(centre);
    }
    this.moving = moving;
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

  /** A finger's movement on the text since its drag began, up the window, scrolls it. */
  private followDrag(time: number): void {
    this.drag.update(time);
    const dragging = this.drag.inputState.size > 0;
    if (!dragging) {
      this.dragProxy.position.set(0, 0, 0);
    } else {
      if (!this.dragging) this.scroll.beginDrag();
      this.scroll.dragTo(this.dragProxy.position.y * SCALE * PX_PER_M);
    }
    this.dragging = dragging;
  }

  /**
   * Sizes the window from `size`, the HTML's visible part to the window's body (the image
   * shows exactly that part, unclipped), and scrolls the HTML from its height, when any changed.
   */
  private layout(document: Document): void {
    const windowPx = { width: this.size.widthM * PX_PER_M, height: this.size.heightM * PX_PER_M };
    const contentWidth = Math.round(windowPx.width - CHROME.padding * 2);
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
    const thumb = this.scroll.thumb;
    const shownThumb =
      thumb === null
        ? { display: 'none' }
        : {
            display: 'flex',
            positionTop:
              CHROME.padding + CHROME.title + CHROME.titleGap + thumb.start * laid.height,
            height: Math.max(12, thumb.size * laid.height),
          };
    const thumbKey = JSON.stringify(shownThumb);
    if (thumbKey !== this.thumbShown) {
      this.thumbShown = thumbKey;
      this.element(document, 'thumb').setProperties(shownThumb);
    }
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
