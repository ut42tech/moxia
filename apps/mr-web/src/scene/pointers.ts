type Hand = { toggleSubPointer(kind: 'ray', enabled: boolean): boolean };

/** The part of IWSDK's `world.input` this needs. */
export type PointerInput = { xr: { multiPointers: Record<'left' | 'right', Hand> } };

/**
 * No rays in immersive sessions (ADR 0029): hands and controllers press (touch) and grab
 * only. Call at every session start. To bring rays back, stop calling this; the window's
 * parts that refuse touch then still take the ray.
 */
export function turnOffRays(input: PointerInput): void {
  input.xr.multiPointers.left.toggleSubPointer('ray', false);
  input.xr.multiPointers.right.toggleSubPointer('ray', false);
}

/** A hand's cursor in IWSDK 1.1.0: `MultiPointer.cursorVisual.cursor` (private in its types). */
type WithCursor = { cursorVisual?: { cursor?: { removeFromParent(): unknown } } };

/**
 * No cursor dot in immersive sessions. IWSDK draws one where any of a hand's pointers meets
 * something, touch and grab too; with rays off it only suggests a ray that is not there.
 * The parts a hand is near show it themselves (hover). Reads IWSDK's private `cursorVisual`;
 * if a later IWSDK renames it, this does nothing and the cursor shows again.
 */
export function hideCursors(input: {
  xr: { multiPointers: Record<'left' | 'right', unknown> };
}): void {
  for (const hand of [input.xr.multiPointers.left, input.xr.multiPointers.right]) {
    (hand as WithCursor).cursorVisual?.cursor?.removeFromParent();
  }
}

/** What of an object `GrabFirst` reads: whether it is one of the parts, or inside one. */
type Part = { parent: Part | null };
type SubPointer = {
  getIntersection(): { object: Part } | undefined;
  getPointerCapture?(): unknown;
};
type GrabHand = {
  toggleSubPointer(kind: 'touch', enabled: boolean): boolean;
  getPointer(kind: 'grab' | 'touch'): SubPointer;
};

/** The part of IWSDK's `world.input` `GrabFirst` needs. */
export type GrabFirstInput = { xr: { multiPointers: Record<'left' | 'right', GrabHand> } };

/**
 * Parts that a hand grabs even next to something a finger can touch, such as a window's move
 * bar under its scrollable text. IWSDK ranks touch over grab, and touch takes over within 15
 * cm of anything touchable, so a pinch on such a part would otherwise never start. Each
 * frame, a hand whose grab would land on one of these parts has its touch turned off; any
 * other hand has it on. Nothing changes while a hand holds or presses something.
 */
export class GrabFirst {
  private readonly parts = new Set<Part>();

  /** Makes `part` (and what is inside it) grab-first; returns the undo. */
  add(part: Part): () => void {
    this.parts.add(part);
    return () => this.parts.delete(part);
  }

  update(input: GrabFirstInput): void {
    for (const hand of [input.xr.multiPointers.left, input.xr.multiPointers.right]) {
      const grab = hand.getPointer('grab');
      if (grab.getPointerCapture?.() || hand.getPointer('touch').getPointerCapture?.()) continue;
      hand.toggleSubPointer('touch', !this.covers(grab.getIntersection()?.object));
    }
  }

  private covers(object: Part | undefined): boolean {
    for (let o = object ?? null; o !== null; o = o.parent) if (this.parts.has(o)) return true;
    return false;
  }
}
