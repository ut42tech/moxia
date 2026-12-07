import {
  CanvasTexture,
  ConeGeometry,
  createSystem,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Entity,
} from '@iwsdk/core';
import type { Pose } from '@moxia/protocol';
import { HeadSender } from '../room/head-sender';
import { canvasFont, whenFontReady } from './canvas-font';
import { headMarkersOf, roomLinkOf } from './room-globals';

/**
 * The person's name above their head, and a small head with a nose pointing where they look,
 * which shows only when head markers are on (the person is in the room to be seen).
 */
function createMarker(name: string): { group: Group; head: Group } {
  const group = new Group();
  const head = new Group();
  const material = new MeshStandardMaterial({ color: 0x4f8cff, roughness: 0.4 });
  head.add(new Mesh(new SphereGeometry(0.09, 24, 16), material));
  const nose = new Mesh(new ConeGeometry(0.03, 0.08, 12), material);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -0.11;
  head.add(nose);
  group.add(head, nameLabel(name));
  return { group, head };
}

function nameLabel(name: string): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const texture = new CanvasTexture(canvas);
  const font = canvasFont(700, 32);
  const draw = (): void => {
    const g = canvas.getContext('2d');
    if (g === null) return;
    g.clearRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#fff';
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 128, 32, 240);
    texture.needsUpdate = true;
  };
  draw();
  // Canvas text does not wait for the font: draw again once it has loaded.
  void whenFontReady(font, name).then(draw);
  const label = new Sprite(new SpriteMaterial({ map: texture }));
  // Small and clear of the hair: a name above the person, not over their face.
  label.scale.set(0.16, 0.04, 1);
  label.position.y = 0.22;
  return label;
}

/**
 * Sends this client's head pose and draws everyone else's (spec 0001 behavior 4). Poses
 * are in the session's reference space: the shared space when aligned, the local space when
 * not co-located. Nothing is sent or drawn while the shared space is pending.
 */
export class HeadSyncSystem extends createSystem({}) {
  private sender!: HeadSender;
  private readonly markers = new Map<string, { entity: Entity; name: string; head: Group }>();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();

  init(): void {
    const link = roomLinkOf(this.world);
    this.sender = new HeadSender((pose) => link.connection.send({ type: 'head', ...pose }));
  }

  update(_delta: number, time: number): void {
    const link = roomLinkOf(this.world);
    const visible = link.visible;
    if (visible) {
      this.player.head.getWorldPosition(this.position);
      this.player.head.getWorldQuaternion(this.rotation);
      const pose: Pose = {
        position: [this.position.x, this.position.y, this.position.z],
        quaternion: [this.rotation.x, this.rotation.y, this.rotation.z, this.rotation.w],
      };
      this.sender.update(pose, time * 1000);
    }
    this.drawMarkers(visible);
  }

  private drawMarkers(visible: boolean): void {
    const link = roomLinkOf(this.world);
    for (const [id, marker] of this.markers) {
      if (!link.heads.has(id) || marker.name !== link.nameOf(id)) {
        marker.entity.dispose();
        this.markers.delete(id);
      }
    }
    const fresh = link.freshHeads();
    const heads = headMarkersOf(this.world).shown;
    for (const [id, pose] of link.heads) {
      let marker = this.markers.get(id);
      if (marker === undefined) {
        const name = link.nameOf(id);
        const { group, head } = createMarker(name);
        const entity = this.world.createTransformEntity(group, { persistent: true });
        marker = { entity, name, head };
        this.markers.set(id, marker);
      }
      const object = marker.entity.object3D;
      if (object === undefined) continue;
      object.visible = visible && fresh.has(id);
      marker.head.visible = heads;
      object.position.fromArray(pose.position);
      object.quaternion.fromArray(pose.quaternion);
    }
  }
}
