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
import { panelText } from '../room/panel-text';
import { linkStatus } from '../room/room-status';
import { levelFraction } from '../speech/level-meter';
import { GATE } from '../speech/voice-gate';
import { CaptionsPage } from './captions-page';
import { CELL, galleryLayout, galleryPage, GALLERY_POOL } from './gallery-pages';
import { sessionDepth } from './depth';
import {
  grabFirstOf,
  headMarkersOf,
  htmlPanelsOf,
  imagesOf,
  micOf,
  roomLinkOf,
  windowRecallOf,
  windowReportOf,
} from './room-globals';
import { SummaryButton } from './summary-button';
import { SummaryView } from './summary-view';
import { TextScroll } from './text-scroll';
import { Thumbnails } from './thumbnails';
import { UI } from './ui-strings';
import { UIKIT_FONT } from './uikit-fonts';
import { type CaptionLine, type Page, WindowContent } from './window-content';
import { NAV_WIDTH, windowLook, type WindowLook } from './window-look';
import { facing, windowPlacement } from './window-placement';
import { PX_PER_M, WindowSize } from './window-size';
import { addBackPlate } from './back-plate';

/**
 * The window's chrome in UIKit units (= CSS px, see `SCALE`), as in `window.uikitml`:
 * padding all round, the gap between the menu and the page, the page's header and its gap.
 */
const CHROME = { padding: 16, gap: 12, header: 40, headerGap: 8 };
/** Narrower than this, the menu shows only its icons (spec 0010). */
const NARROW_M = 0.5;
/** The move bar's mark: its height at rest and with a hand near, in UIKit units. */
const BAR = { rest: 10, near: 16 };
/** The level meter's width in UIKit units (`.meter`). */
const METER_WIDTH = 300;
/** UIKit's unit is 1 cm; this makes one unit one CSS px of the drawn HTML. */
const SCALE = 100 / PX_PER_M;
/** Frames with a viewer pose before the window is placed: the camera follows a frame late. */
const POSED_FRAMES = 3;
/** The share confirmation's card (`.card`): its padding, and the widest its picture gets. */
const CARD = { padding: 20, border: 2, maxImage: 360, margin: 24 };

type Listener = (event: { stopPropagation(): void }) => void;
type EventType = 'click' | 'pointerdown' | 'pointerenter' | 'pointerleave';
type Element = {
  setProperties(props: Record<string, unknown>): void;
  addEventListener(type: EventType, listener: Listener): void;
  removeEventListener(type: EventType, listener: Listener): void;
};
type Document = { getElementById(id: string): unknown };

/**
 * The user's window (spec 0010): one UIKit panel with a menu (Summary, Captions, Status, the
 * microphone) and the chosen page. In mixed reality it is always there, placed in front of
 * the user when the session starts; outside it, it shows when a summary is asked. The
 * summary and captions are HTML (drawn only, ADR 0030) shown as an image of their visible
 * part; the HTML scrolls itself (never clipped by UIKit: see `HtmlContent`), follows the text
 * as it streams, and scrolls when a finger drags it. As Horizon OS's windows: the bar under
 * it is grabbed to move it (it keeps facing the user while it moves), and an arc outside its
 * bottom-right corner is grabbed to resize it. It never moves on its own; the palm's button
 * (`PalmButtonSystem`) brings it back in front of the user. Nothing else on it takes a grab
 * or a press but its buttons. Never synced: only this user sees it.
 */
export class UserWindowSystem extends createSystem({}) {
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
  private readonly size = new WindowSize();
  private readonly scroll = new TextScroll();
  private readonly rendered = new WindowContent();
  private readonly summaryButton = new SummaryButton();
  private readonly drawButton = new SummaryButton();
  /** The picture each cell's Share button stands for, as last laid out. */
  private shareTargets: (string | null)[] = Array.from({ length: GALLERY_POOL }, () => null);
  /** The gallery page shown (spec 0011). */
  private galleryIndex = 0;
  /** The texture each cell's image was last given, so it is set only when it changes. */
  private readonly cellImages: (Texture | null)[] = Array.from(
    { length: GALLERY_POOL },
    () => null,
  );
  private thumbnails!: Thumbnails;
  /** The pager's label as last laid out. */
  private galleryLabel = '0/0';
  /** The picture whose share is being confirmed (spec 0011 Behavior 6), or null. */
  private asking: string | null = null;
  /** The share confirmation's picture as last set. */
  private askingImage: Texture | null = null;
  private page: Page = 'summary';
  private shown = false;
  /** Frames of the current session with a viewer pose, until the window is placed. */
  private posedFrames = 0;
  private wasPresenting = false;
  private wasBusy = false;
  private moving = false;
  private resizing = false;
  private dragging = false;
  private statusDirty = true;
  private wired = false;
  /** What the window last laid out: `window w×h` and `content w×h`, to skip unchanged frames. */
  private laidOut = '';
  /** Each element's properties from `windowLook` and the scroll marker, as last set. */
  private readonly applied = new Map<string, string>();
  /** Where the HTML was last scrolled to, in CSS px. */
  private scrolledTo = -1;
  private shownLevel = -1;
  private readonly at = { head: new Vector3(), centre: new Vector3(), offset: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    this.holder = new Group();
    this.holder.name = 'User Window';
    this.holder.visible = false;
    this.holder.scale.setScalar(SCALE);
    this.holder.add(this.proxy, this.dragProxy);
    this.entity = this.world.createTransformEntity(this.holder, { persistent: true });
    this.entity.addComponent(PanelUI, { config: `${import.meta.env.BASE_URL}ui/window.uikitml` });
    // The mouse outside mixed reality; in it, a finger presses the buttons and drags the
    // text, and the hand grabs the bar and the resize arc. The grab component only lets the
    // grab pointer find the window; the bar's own handle moves it, so it can turn as it moves.
    this.entity.addComponent(RayInteractable);
    this.entity.addComponent(PokeInteractable);
    this.entity.addComponent(OneHandGrabbable, { translate: true, rotate: false });

    this.content = htmlPanelsOf(this.world).create({ className: 'rounded-xl bg-card' });
    this.view = renderInto(this.content, null);
    this.thumbnails = new Thumbnails((imageId) => imagesOf(this.world).url(imageId));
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

    this.cleanupFuncs.push(roomLinkOf(this.world).onChange(() => this.roomChanged()));
    this.cleanupFuncs.push(micOf(this.world).onChange(() => (this.statusDirty = true)));
    this.cleanupFuncs.push(headMarkersOf(this.world).onChange(() => (this.statusDirty = true)));
    this.cleanupFuncs.push(() => {
      this.view.unmount();
      this.content.dispose();
      this.thumbnails.dispose();
    });
  }

  update(_delta: number, time: number): void {
    const document = this.document();
    if (document !== undefined) this.wire(document);
    this.followSession();
    this.render();
    if (document !== undefined) {
      this.statusPage(document);
      this.summarizeButton(document);
      this.drawLook(document);
    }
    if (this.shown && document !== undefined) {
      this.followMove(time);
      this.followResize(time);
      this.followDrag(time);
      this.recall();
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
    if (element === undefined || element === null) throw new Error(`window.uikitml: no #${id}`);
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
    // the frame, the titles and the gaps are never pressed or grabbed. The buttons take
    // both, the text takes a finger (to drag it), the bar and the resize arc only a grab.
    const root = this.element(document, 'root');
    this.cleanupFuncs.push(
      addBackPlate(this.element<Object3D>(document, 'root'), this.element(document, 'window')),
    );
    root.setProperties({
      ...UIKIT_FONT,
      anchorX: 'left',
      anchorY: 'top',
      pointerEventsType: { deny: ['touch', 'grab'] },
    });
    this.element(document, 'body').setProperties({ pointerEventsType: { deny: 'grab' } });
    this.element(document, 'bar').setProperties({ pointerEventsType: { deny: 'touch' } });
    this.element(document, 'resize').setProperties({ pointerEventsType: { deny: 'touch' } });
    for (const id of this.buttons()) {
      this.element(document, id).setProperties({ pointerEventsType: { deny: 'grab' } });
    }
    // No press reaches GrabSystem's handle on the window's object, which takes any pointer
    // but the ray and would hold the window on it: on a fingertip it never lets go, since the
    // window follows the finger.
    this.listen(root, 'pointerdown', (event) => event.stopPropagation());
    for (const page of ['summary', 'captions', 'images', 'status'] as const) {
      this.on(document, `nav-${page}`, () => this.select(page));
      this.element(document, `nav-${page}-label`).setProperties({ text: UI.pages[page] });
    }
    this.on(document, 'mic', () => void micOf(this.world).toggle());
    this.on(document, 'head-markers', () => headMarkersOf(this.world).toggle());
    this.on(document, 'summarize', () => void roomLinkOf(this.world).requestSummary());
    this.on(document, 'draw', () => imagesOf(this.world).draw());
    this.element(document, 'summarize-label').setProperties({ text: UI.summarize });
    this.element(document, 'draw-label').setProperties({ text: UI.draw });
    this.element(document, 'note').setProperties({ text: UI.needsFlag });
    this.element(document, 'gallery-empty').setProperties({ text: UI.noPictures });
    this.on(document, 'prev', () => (this.galleryIndex = Math.max(0, this.galleryIndex - 1)));
    this.on(document, 'next', () => (this.galleryIndex += 1));
    for (let slot = 0; slot < GALLERY_POOL; slot++) {
      this.element(document, `cell-${slot}-share-label`).setProperties({ text: UI.share });
      this.on(document, `cell-${slot}-share`, () => {
        const imageId = this.shareTargets[slot];
        if (imageId !== null && imageId !== undefined) this.ask(document, imageId);
      });
    }
    this.element(document, 'share-question').setProperties({ text: UI.confirmShare });
    this.element(document, 'share-yes-label').setProperties({ text: UI.share });
    this.element(document, 'share-no-label').setProperties({ text: UI.cancel });
    this.on(document, 'share-yes', () => {
      const imageId = this.asking;
      this.ask(document, null);
      if (imageId !== null) imagesOf(this.world).share(imageId);
    });
    this.on(document, 'share-no', () => this.ask(document, null));
    // A hand near the bar: its mark thickens, as Horizon OS's does.
    const mark = this.element(document, 'bar-mark');
    const bar = this.element(document, 'bar');
    this.listen(bar, 'pointerenter', () => mark.setProperties({ height: BAR.near }));
    this.listen(bar, 'pointerleave', () => mark.setProperties({ height: BAR.rest }));
    // Near the bar and the arc a pinch grabs, even though the text a finger takes is close.
    for (const id of ['bar', 'resize']) {
      this.cleanupFuncs.push(grabFirstOf(this.world).add(this.element<Object3D>(document, id)));
    }
    this.cleanupFuncs.push(this.resize.bind(this.element<Object3D>(document, 'resize')));
    this.cleanupFuncs.push(this.drag.bind(this.element<Object3D>(document, 'body')));
    this.cleanupFuncs.push(this.move.bind(this.element<Object3D>(document, 'bar')));
    this.element(document, 'threshold').setProperties({
      positionLeft: Math.round(levelFraction(GATE.thresholdDbfs) * METER_WIDTH),
    });
    this.setInteractive(document, this.shown);
  }

  private buttons(): string[] {
    const shares = Array.from({ length: GALLERY_POOL }, (_, slot) => `cell-${slot}-share`);
    return [
      'nav-summary',
      'nav-captions',
      'nav-images',
      'nav-status',
      'mic',
      'head-markers',
      'summarize',
      'draw',
      'prev',
      'next',
      ...shares,
      'share-yes',
      'share-no',
    ];
  }

  /**
   * Asks before sharing (spec 0011 Behavior 6): a card with the picture, Share and Cancel,
   * a little in front of the window. While it asks, the menu and the page are hidden, so
   * nothing draws over the card or takes a press but its buttons. Null puts it away.
   */
  private ask(document: Document, imageId: string | null): void {
    if (imageId === this.asking) return;
    this.asking = imageId;
    this.element(document, 'share-confirm').setProperties({
      display: imageId === null ? 'none' : 'flex',
    });
  }

  private listen(element: Element, type: EventType, listener: Listener): void {
    element.addEventListener(type, listener);
    this.cleanupFuncs.push(() => element.removeEventListener(type, listener));
  }

  private on(document: Document, id: string, run: () => void): void {
    this.listen(this.element(document, id), 'click', run);
  }

  private select(page: Page): void {
    if (page === this.page) return;
    this.page = page;
    // The summary follows its end; the gallery opens on its first page, the newest pictures.
    this.scroll.follow();
    const document = this.document();
    if (document !== undefined) this.ask(document, null);
    if (page === 'images') {
      this.galleryIndex = 0;
      void imagesOf(this.world).loadMore();
    }
    this.scrolledTo = -1;
  }

  /** A new summary request shows the Summary page, and the window if it is not there. */
  private roomChanged(): void {
    this.statusDirty = true;
    const { outputs } = roomLinkOf(this.world);
    if (outputs.busy && !this.wasBusy) {
      this.select('summary');
      this.scroll.follow();
      if (!this.shown) this.show();
    }
    this.wasBusy = outputs.busy;
  }

  /**
   * In mixed reality the window is always there: placed in front of the user once the
   * session's viewer pose has reached the camera, and hidden when the session ends.
   */
  private followSession(): void {
    const xr = this.world.renderer.xr;
    const presenting = xr.isPresenting;
    if (presenting && !this.wasPresenting) this.posedFrames = 0;
    if (!presenting && this.wasPresenting) this.hide();
    this.wasPresenting = presenting;
    if (!presenting || this.posedFrames >= POSED_FRAMES) return;
    const frame = xr.getFrame();
    const space = xr.getReferenceSpace();
    if (frame === null || space === null || !frame.getViewerPose(space)) return;
    this.posedFrames += 1;
    if (this.posedFrames === POSED_FRAMES) this.show();
  }

  /** Renders the page's HTML when what it draws changed. Hidden, nothing is in the DOM. */
  private render(): void {
    const link = roomLinkOf(this.world);
    const captions: CaptionLine[] = link.captions
      .all()
      .map((c) => ({ name: link.nameOf(c.connectionId), text: c.text, final: c.final }));
    const next = this.rendered.next({
      shown: this.shown,
      page: this.page,
      output: link.outputs.latest,
      pending: link.outputs.busy,
      captions,
    });
    if (next === null) return;
    this.view.update(
      next.kind === 'summary'
        ? createElement(SummaryView, { output: next.output, pending: next.pending })
        : next.kind === 'captions'
          ? createElement(CaptionsPage, { captions: next.captions })
          : null,
    );
    // The browser repaints changed drawables; asking costs nothing where it already will.
    htmlPanelsOf(this.world).host.requestPaint();
  }

  /** The status page's texts when the room or the microphone changed, and the level meter. */
  private statusPage(document: Document): void {
    const mic = micOf(this.world);
    const width = Math.round((mic.state === 'on' ? levelFraction(mic.level) : 0) * METER_WIDTH);
    if (width !== this.shownLevel) {
      this.shownLevel = width;
      this.element(document, 'level').setProperties({ width });
    }
    if (!this.statusDirty) return;
    this.statusDirty = false;
    const link = roomLinkOf(this.world);
    const text = panelText(linkStatus(link, '', mic.state, sessionDepth(this.world.session)));
    const ids = { ...text, 'mic-state': text.mic };
    for (const [id, value] of Object.entries(ids)) {
      if (id === 'mic') continue;
      this.element(document, id).setProperties({ text: value });
    }
    const markers = headMarkersOf(this.world).shown ? 'on' : 'off';
    this.element(document, 'head-markers-label').setProperties({ text: UI.headMarkers[markers] });
  }

  /** The Summarize button (spec 0009): dimmed and unpressable while writing or unsupported. */
  private summarizeButton(document: Document): void {
    const look = this.summaryButton.next({
      shown: this.shown && this.page === 'summary',
      idle: !roomLinkOf(this.world).outputs.busy,
      supported: htmlPanelsOf(this.world).supportedInSession(),
    });
    if (look === null) return;
    this.element(document, 'summarize').setProperties({
      pointerEvents: look.pointerEvents,
      opacity: look.opacity,
    });
  }

  /** The Draw button (spec 0011): pressable while the Images page shows. */
  private drawLook(document: Document): void {
    const look = this.drawButton.next({
      shown: this.shown && this.page === 'images',
      idle: true,
      supported: true,
    });
    if (look === null) return;
    this.element(document, 'draw').setProperties({
      pointerEvents: look.pointerEvents,
      opacity: look.opacity,
    });
  }

  /**
   * The Images page (spec 0011): a page of cells, each its picture (a plain texture), its
   * time and its Share button, laid out by UIKit, and the pager. Loads the gallery's next
   * page from api when the last page shows.
   */
  private galleryLook(
    document: Document,
    look: WindowLook,
    width: number,
    height: number,
    windowPx: { width: number; height: number },
  ): void {
    this.shareTargets = Array.from({ length: GALLERY_POOL }, () => null);
    // While the share confirmation shows, the menu and the page under it are hidden.
    const hidden = this.asking !== null;
    look.nav = { ...look.nav, display: hidden ? 'none' : 'flex' };
    look.main = { display: hidden ? 'none' : 'flex' };
    if (this.page !== 'images') return;
    const images = imagesOf(this.world);
    const layout = galleryLayout(width, height);
    const view = galleryPage(images.items, this.galleryIndex, layout.perPage);
    this.galleryIndex = view.page;
    if (!view.next && images.hasMore) void images.loadMore();
    look['gallery-empty'] = { display: view.cells.length === 0 ? 'flex' : 'none' };
    look['page-label'] = { text: view.label };
    this.galleryLabel = view.label;
    const pager = (on: boolean) => ({ opacity: on ? 1 : 0.4, pointerEvents: on ? 'auto' : 'none' });
    look.prev = pager(view.prev);
    look.next = pager(view.next);
    // Cells wrap in a box exactly `columns` wide.
    look.cells = {
      width: layout.columns * layout.cellWidth + (layout.columns - 1) * CELL.gap,
      display: view.cells.length === 0 ? 'none' : 'flex',
    };
    look.pager = { display: view.cells.length === 0 ? 'none' : 'flex' };
    this.askLook(document, look, windowPx);
    for (let slot = 0; slot < GALLERY_POOL; slot++) {
      const cell = slot < layout.perPage ? view.cells[slot] : undefined;
      if (cell === undefined) {
        look[`cell-${slot}`] = { display: 'none' };
        this.setCellImage(document, slot, null);
        continue;
      }
      const texture = cell.imageId === null ? null : this.thumbnails.get(cell.imageId);
      look[`cell-${slot}`] = { display: 'flex', width: layout.cellWidth };
      look[`cell-${slot}-box`] = { width: layout.cellWidth, height: layout.imageHeight };
      look[`cell-${slot}-text`] = {
        display: texture === null ? 'flex' : 'none',
        text: cell.text ?? '',
      };
      look[`cell-${slot}-time`] = { text: cell.time };
      look[`cell-${slot}-share`] = { display: cell.shareable ? 'flex' : 'none' };
      this.setCellImage(document, slot, texture, layout.cellWidth, layout.imageHeight);
      if (cell.shareable) this.shareTargets[slot] = cell.imageId;
    }
  }

  /** The share confirmation over the whole window, its picture as wide as fits. */
  private askLook(
    document: Document,
    look: WindowLook,
    windowPx: { width: number; height: number },
  ): void {
    look['share-confirm'] = {
      width: Math.round(windowPx.width - CARD.border * 2),
      height: Math.round(windowPx.height - CARD.border * 2),
    };
    const texture = this.asking === null ? null : this.thumbnails.get(this.asking);
    // The card keeps a margin inside the window; its question wraps to the card.
    const inset = 2 * (CARD.padding + CARD.border);
    const card = Math.round(Math.min(CARD.maxImage + inset, windowPx.width - 2 * CARD.margin));
    const width = card - inset;
    look['share-card'] = { width: card };
    look['share-question'] = { width, textAlign: 'center' };
    look['share-image'] = {
      display: texture === null ? 'none' : 'flex',
      width,
      height: Math.round(width / 1.5),
    };
    if (texture !== null && texture !== this.askingImage) {
      this.askingImage = texture;
      this.element(document, 'share-image').setProperties({ src: texture, keepAspectRatio: false });
    }
  }

  /** Shows `texture` in a cell's picture, or hides it; set only when it changes. */
  private setCellImage(
    document: Document,
    slot: number,
    texture: Texture | null,
    width = 0,
    height = 0,
  ): void {
    const image = this.element(document, `cell-${slot}-image`);
    if (texture === null) {
      if (this.cellImages[slot] !== null) image.setProperties({ display: 'none' });
      this.cellImages[slot] = null;
      return;
    }
    if (this.cellImages[slot] !== texture) {
      this.cellImages[slot] = texture;
      image.setProperties({ src: texture, keepAspectRatio: false, display: 'flex' });
    }
    image.setProperties({ width, height });
  }

  /** Puts the window in front of the user's chest, facing them (spec 0010). */
  private placeInFront(): void {
    const camera = this.world.camera;
    const head = camera.getWorldPosition(this.at.head).toArray() as Vec3;
    const quaternion = camera.getWorldQuaternion(this.turn).toArray() as Quat;
    const placed = windowPlacement({ position: head, quaternion }, this.size.heightM);
    this.holder.quaternion.fromArray(placed.quaternion);
    this.placeCentre(this.at.centre.fromArray(placed.position));
  }

  private show(): void {
    this.placeInFront();
    this.scroll.follow();
    this.shown = true;
    this.holder.visible = true;
    this.laidOut = '';
    this.applied.clear();
    this.scrolledTo = -1;
    const document = this.document();
    if (document !== undefined) this.setInteractive(document, true);
  }

  private hide(): void {
    const document = this.document();
    if (document !== undefined) this.ask(document, null);
    this.resize.cancel();
    this.drag.cancel();
    this.move.cancel();
    this.shown = false;
    this.holder.visible = false;
    if (document !== undefined) this.setInteractive(document, false);
  }

  /** A hidden window refuses every pointer (pointers reach hidden objects). */
  private setInteractive(document: Document, on: boolean): void {
    const value = on ? 'auto' : 'none';
    for (const id of ['root', 'window', 'body', 'bar', 'resize', ...this.buttons()]) {
      this.element(document, id).setProperties({ pointerEvents: value });
    }
    // The Summarize and Draw buttons' own states are applied again when the window shows.
    this.summaryButton.reset();
    this.drawButton.reset();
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

  /**
   * The palm's button asked for the window (spec 0010): whatever a hand was doing with it
   * stops, and it is put in front of the user again, keeping its size and page.
   */
  private recall(): void {
    if (!windowRecallOf(this.world).take()) return;
    this.resize.cancel();
    this.drag.cancel();
    this.move.cancel();
    this.moving = this.resizing = this.dragging = false;
    this.placeInFront();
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
   * Sizes the window from `size`, the page's look (menu, title, what shows), the HTML's
   * visible part to the page's body (the image shows exactly that part, unclipped), and
   * scrolls the HTML from its height, when any changed.
   */
  private layout(document: Document): void {
    const windowPx = { width: this.size.widthM * PX_PER_M, height: this.size.heightM * PX_PER_M };
    const narrow = this.size.widthM < NARROW_M;
    const look = windowLook({
      page: this.page,
      narrow,
      supported: htmlPanelsOf(this.world).supportedInSession(),
      mic: micOf(this.world).state,
    });
    const nav = narrow ? NAV_WIDTH.narrow : NAV_WIDTH.wide;
    const contentWidth = Math.round(windowPx.width - CHROME.padding * 2 - nav - CHROME.gap);
    const viewHeight = Math.round(
      windowPx.height - CHROME.padding * 2 - CHROME.header - CHROME.headerGap,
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
    const thumb = look.body?.display === 'flex' ? this.scroll.thumb : null;
    look.thumb =
      thumb === null
        ? { display: 'none' }
        : {
            display: 'flex',
            positionTop:
              CHROME.padding + CHROME.header + CHROME.headerGap + thumb.start * laid.height,
            height: Math.max(12, thumb.size * laid.height),
          };
    this.galleryLook(document, look, contentWidth, viewHeight, windowPx);
    this.apply(document, look);
  }

  /** Sets each element's properties that changed since they were last set. */
  private apply(document: Document, look: WindowLook): void {
    for (const [id, props] of Object.entries(look)) {
      const key = JSON.stringify(props);
      if (this.applied.get(id) === key) continue;
      this.applied.set(id, key);
      this.element(document, id).setProperties(props);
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

  /** Where the window is and which page it shows, for the page's status text. */
  private report(): void {
    const report = windowReportOf(this.world);
    if (!this.shown) {
      report.set(null);
      report.setGallery(null);
      return;
    }
    const document = this.document();
    if (this.page !== 'images' || document === undefined) {
      report.setGallery(null);
    } else {
      const shares = this.shareTargets.flatMap((target, slot) =>
        target === null
          ? []
          : [
              this.element<Object3D>(document, `cell-${slot}-share`)
                .getWorldPosition(this.at.offset)
                .toArray(),
            ],
      );
      const at = (id: string) =>
        this.element<Object3D>(document, id).getWorldPosition(this.at.offset).toArray();
      report.setGallery({
        label: this.galleryLabel,
        shares,
        asking: this.asking === null ? null : { yes: at('share-yes'), no: at('share-no') },
      });
    }
    const centre = this.centre(this.at.centre);
    report.set({
      position: centre.toArray() as Vec3,
      widthM: this.size.widthM,
      heightM: this.size.heightM,
      page: this.page,
    });
  }
}
