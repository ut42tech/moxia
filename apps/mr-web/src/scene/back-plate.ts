import { BackSide, Mesh, MeshBasicMaterial, type Matrix4, type Object3D } from '@iwsdk/core';
import { roundedCardGeometry } from './rounded-card';

/** What of a UIKit component the plate follows: the matrix of its panel in the root's space. */
interface PanelLike {
  globalPanelMatrix: {
    peek(): Matrix4 | undefined;
  };
  size: { peek(): [number, number] | undefined };
}

// The front's card colour (#ffffff) a little darker: the back of the same card. The panels'
// dark variant is not detectable from here, so the light one is used.
const material = new MeshBasicMaterial({ color: 0xdcdee3, side: BackSide });

/**
 * A rounded card, with the front's corners, on the back of a UIKit panel. UIKit draws only the front, so from behind a
 * panel vanished and people lost where it was. The card is drawn only from behind (the front
 * culls it), so it never covers the panel's content, and it never shows the content mirrored.
 * `root` is the UIKit root component; `target` is the element whose size the card takes. The
 * card is the root's sibling (a UIKit container takes only UIKit children) and follows the
 * root and the element every frame, as either moves or resizes. It takes no pointer. Returns
 * the undo.
 */
export function addBackPlate(root: Object3D, target: unknown): () => void {
  const parent = root.parent;
  if (parent === null) return () => {};
  const panel = target as PanelLike;
  const plate = new Mesh(roundedCardGeometry(1, 1), material);
  plate.name = 'Back Plate';
  // No pointer finds it: not the ray, and not a fingertip or grab, which test spheres
  // against a mesh's own geometry. A finger pressing through the window would otherwise
  // touch the card and drag the window.
  plate.pointerEvents = 'none';
  plate.updateMatrix = () => {
    const matrix = panel.globalPanelMatrix.peek();
    plate.visible = matrix !== undefined && root.visible;
    const size = panel.size.peek();
    if (size !== undefined && size[0] > 0 && size[1] > 0) {
      const next = roundedCardGeometry(size[0], size[1]);
      if (plate.geometry !== next) plate.geometry = next;
    }
    if (matrix !== undefined) plate.matrix.multiplyMatrices(root.matrix, matrix);
  };
  parent.add(plate);
  return () => plate.removeFromParent();
}
