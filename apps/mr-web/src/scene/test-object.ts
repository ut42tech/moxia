import {
  BoxGeometry,
  DepthOccludable,
  createSystem,
  GrabSystem,
  Grabbed,
  Mesh,
  MeshStandardMaterial,
  OneHandGrabbable,
  type Entity,
} from '@iwsdk/core';
import type { Pose } from '@moxia/protocol';
import { ItemMover } from '../room/item-mover';
import { roomLinkOf } from './room-globals';
import { SharedItem } from './shared-item-component';

const SIZE = 0.15;

/**
 * The room's shared test object (spec 0001 behavior 4): a cube anyone can grab with a hand
 * or the squeeze button. The room decides who holds it; while this client holds it, its
 * moves are sent, and otherwise the cube follows the room. Hidden while the shared space is
 * pending.
 */
export class TestObjectSystem extends createSystem({
  held: { required: [SharedItem, Grabbed] },
}) {
  private cube!: Entity;
  private mover!: ItemMover;
  private mine = false;
  /** Show the room's pose; false from a local release until the room confirms it. */
  private followRoom = true;

  init(): void {
    const link = roomLinkOf(this.world);
    const mesh = new Mesh(
      new BoxGeometry(SIZE, SIZE, SIZE),
      new MeshStandardMaterial({ color: 0xf2a541, roughness: 0.5 }),
    );
    mesh.name = 'Test Object';
    mesh.visible = false;
    this.cube = this.world.createTransformEntity(mesh, { persistent: true });
    this.cube.addComponent(SharedItem);
    this.cube.addComponent(OneHandGrabbable, {});
    // Spec 0007: a real hand or person in front hides it.
    this.cube.addComponent(DepthOccludable);

    this.mover = new ItemMover(
      (msg) => link.connection.send(msg),
      () => link.connection.connectionId,
    );
    this.queries.held.subscribe('qualify', () => this.mover.grabbed());
    this.queries.held.subscribe('disqualify', () => {
      if (this.mine) this.followRoom = false;
      this.mine = false;
      this.mover.released(this.pose());
    });
    this.cleanupFuncs.push(
      link.connection.onItem(({ type: _type, ...state }) => {
        const answer = this.mover.itemChanged(state);
        if (answer === 'ignore') return;
        this.mine = answer === 'mine';
        this.followRoom = answer !== 'mine';
        if (answer === 'refused') this.world.getSystem(GrabSystem)?.forceRelease(this.cube);
      }),
    );
  }

  update(_delta: number, time: number): void {
    const link = roomLinkOf(this.world);
    const object = this.cube.object3D;
    if (object === undefined) return;
    object.visible = link.visible && link.item !== null;
    const held = this.cube.hasComponent(Grabbed);
    if (held && !link.visible) {
      // A grab that started while hidden (the space went pending) is let go.
      this.world.getSystem(GrabSystem)?.forceRelease(this.cube);
      return;
    }
    if (held) {
      if (this.mine) this.mover.moved(this.pose(), time * 1000);
      return;
    }
    if (this.followRoom && link.item !== null) {
      object.position.fromArray(link.item.position);
      object.quaternion.fromArray(link.item.quaternion);
    }
  }

  private pose(): Pose {
    const object = this.cube.object3D;
    if (object === undefined) return { position: [0, 1, -1], quaternion: [0, 0, 0, 1] };
    return {
      position: [object.position.x, object.position.y, object.position.z],
      quaternion: [
        object.quaternion.x,
        object.quaternion.y,
        object.quaternion.z,
        object.quaternion.w,
      ],
    };
  }
}
