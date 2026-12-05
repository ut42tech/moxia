import {
  createSystem,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RayInteractable,
  Vector3,
  type Entity,
} from '@iwsdk/core';
import type { Quat, Vec3 } from '@moxia/protocol';
import { HandleStore } from '@pmndrs/handle';
import { createElement } from 'react';
import { type HtmlPanel, type PanelRender, renderInto } from '../html-panel';
import { htmlPanelsOf, roomLinkOf } from './room-globals';
import { SummaryContent } from './summary-content';
import { facing, summaryPlacement } from './summary-placement';
import { SummaryView } from './summary-view';

const PANEL_WIDTH_M = 0.4;
const BAR = { widthM: 0.12, heightM: 0.012, gapM: 0.03 };

/**
 * The user's summary panel (spec 0009): one HTML panel and a bar under it, shown in front of
 * the user when they ask for a summary, filled as it streams. The bar moves the panel (translate
 * only) and turns it toward the user on release. Closing hides it; the output stays in the
 * room link. Never synced: only this user sees it.
 */
export class SummaryPanelSystem extends createSystem({}) {
  private entity!: Entity;
  private group!: Group;
  private panel!: HtmlPanel;
  private bar!: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private view!: PanelRender;
  private handle!: HandleStore<unknown>;
  private shown = false;
  private wasBusy = false;
  private dragging = false;
  private changed = true;
  private readonly content = new SummaryContent();
  private readonly at = { head: new Vector3(), panel: new Vector3() };
  private readonly turn = new Quaternion();

  init(): void {
    this.group = new Group();
    this.group.name = 'Summary Panel';
    this.group.visible = false;
    this.panel = htmlPanelsOf(this.world).create({
      widthM: PANEL_WIDTH_M,
      className: 'w-[480px] overflow-hidden rounded-xl',
    });
    this.bar = new Mesh(
      new PlaneGeometry(BAR.widthM, BAR.heightM),
      new MeshBasicMaterial({ color: 0xc9cbd1, side: DoubleSide, toneMapped: false }),
    );
    this.bar.name = 'Summary Panel Bar';
    this.group.add(this.panel.object, this.bar);
    this.entity = this.world.createTransformEntity(this.group, { persistent: true });
    // Rays stop at the panel and the bar, and do not grab what is behind them.
    this.entity.addComponent(RayInteractable);
    this.setPointerEvents(false);

    this.handle = new HandleStore(this.group, () => ({
      rotate: false,
      scale: false,
      translate: true,
      multitouch: false,
    }));
    const unbind = this.handle.bind(this.bar);
    this.view = renderInto(this.panel, null);

    const link = roomLinkOf(this.world);
    this.cleanupFuncs.push(link.onChange(() => (this.changed = true)));
    this.cleanupFuncs.push(() => {
      unbind();
      this.view.unmount();
      this.panel.dispose();
      this.bar.geometry.dispose();
      this.bar.material.dispose();
    });
  }

  update(_delta: number, time: number): void {
    if (this.changed) {
      this.changed = false;
      this.refresh();
    }
    if (!this.shown) return;
    // The plane's height follows the drawn content; the bar stays just under it.
    const height = this.panel.object.geometry.parameters.height;
    this.bar.position.set(0, -height / 2 - BAR.gapM, 0);
    this.handle.update(time);
    const dragging = this.handle.inputState.size > 0;
    if (this.dragging && !dragging) this.faceHead();
    this.dragging = dragging;
  }

  /**
   * Shows the panel in front of the user on a new request, and renders the latest output while
   * it shows, only when that changed. A hidden panel holds no content, so nothing hidden is in
   * the page's DOM.
   */
  private refresh(): void {
    const { outputs } = roomLinkOf(this.world);
    if (outputs.busy && !this.wasBusy) this.show();
    this.wasBusy = outputs.busy;
    const content = this.content.next({ shown: this.shown, output: outputs.latest });
    if (content === null) return;
    this.view.update(
      content.shown
        ? createElement(SummaryView, { output: content.output, onClose: () => this.hide() })
        : null,
    );
    // The browser repaints changed drawables; asking costs nothing where it already will.
    htmlPanelsOf(this.world).host.requestPaint();
  }

  private show(): void {
    const camera = this.world.camera;
    const head = camera.getWorldPosition(this.at.head).toArray() as Vec3;
    const quaternion = camera.getWorldQuaternion(this.turn).toArray() as Quat;
    const placed = summaryPlacement({ position: head, quaternion });
    this.group.position.fromArray(placed.position);
    this.group.quaternion.fromArray(placed.quaternion);
    this.shown = true;
    this.group.visible = true;
    this.panel.setInteractive(true);
    this.setPointerEvents(true);
  }

  private hide(): void {
    this.handle.cancel();
    this.dragging = false;
    this.shown = false;
    this.group.visible = false;
    this.panel.setInteractive(false);
    this.setPointerEvents(false);
    this.changed = true;
  }

  /** Turns the panel about the vertical to face the user (after a drag). */
  private faceHead(): void {
    const head = this.world.camera.getWorldPosition(this.at.head).toArray() as Vec3;
    const from = this.group.getWorldPosition(this.at.panel).toArray() as Vec3;
    this.group.quaternion.fromArray(facing(from, head));
  }

  /**
   * Rays reach hidden objects, so a hidden panel refuses them. Set on the children: the
   * input system sets `auto` on the entity's object, and a child's own value wins.
   */
  private setPointerEvents(on: boolean): void {
    const value = on ? 'auto' : 'none';
    this.panel.object.pointerEvents = value;
    this.bar.pointerEvents = value;
  }
}
